import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";

const MIGRATIONS = new URL("migrations/", import.meta.url);
const SQLITE_CONSTRAINT_UNIQUE = 2067;

export type Kind = "weighted" | "bodyweight" | "timed";
export type Exercise = { id: number; name: string; kind: Kind; notes: string };
export type EntrySet = { weight: number | null; reps: number | null; duration: number | null };
export type Entry = {
  id: number;
  exerciseId: number;
  day: string;
  notes: string;
  sets: EntrySet[];
};
export type Cardio = {
  id: number;
  machine: "treadmill" | "stairstepper";
  day: string;
  duration: number;
  level: number | null;
  steps: number | null;
  distance: number | null;
  speed: number | null;
  incline: number | null;
  notes: string;
};
export type WeighIn = { id: number; day: string; weight: number; notes: string };
export type Data = {
  exercises: Exercise[];
  entries: Entry[];
  cardio: Cardio[];
  weighIns: WeighIn[];
  dayNotes: Record<string, string>;
};

export class DuplicateNameError extends Error {}

export function openDb(path: string) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  migrate(db);
  return db;
}

/** Applies each numbered migration newer than the database's `user_version`, in order. */
function migrate(db: DatabaseSync) {
  const { user_version: current } = db.prepare("PRAGMA user_version").get() as {
    user_version: number;
  };
  const files = readdirSync(MIGRATIONS)
    .filter((file) => file.endsWith(".sql"))
    .sort();
  for (const file of files) {
    const version = Number.parseInt(file, 10);
    if (version <= current) continue;
    transaction(db, () => {
      db.exec(readFileSync(new URL(file, MIGRATIONS), "utf8"));
      db.exec(`PRAGMA user_version = ${version}`);
    });
  }
}

function transaction<T>(db: DatabaseSync, run: () => T): T {
  db.exec("BEGIN");
  try {
    const result = run();
    db.exec("COMMIT");
    return result;
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

// Columns are renamed to the names the frontend uses, and missing notes come back as "".
const EXERCISE = "SELECT id, name, kind, coalesce(notes, '') AS notes FROM exercises";
const ENTRY =
  "SELECT id, exercise_id AS exerciseId, day, coalesce(notes, '') AS notes FROM entries";
const SET =
  "SELECT entry_id AS entryId, weight_lb AS weight, reps, duration_s AS duration FROM sets";
const CARDIO = `SELECT id, machine, day, duration_s AS duration, level, steps, distance_mi AS distance,
  speed_mph AS speed, incline_pct AS incline, coalesce(notes, '') AS notes FROM cardio`;
const WEIGH_IN = "SELECT id, day, weight_lb AS weight, coalesce(notes, '') AS notes FROM weigh_ins";

export function loadData(db: DatabaseSync): Data {
  const sets = db.prepare(`${SET} ORDER BY entry_id, position`).all() as (EntrySet & {
    entryId: number;
  })[];
  const setsByEntry = Map.groupBy(sets, (set) => set.entryId);
  const entries = db.prepare(`${ENTRY} ORDER BY day, id`).all() as Omit<Entry, "sets">[];
  const dayNotes = db.prepare("SELECT day, notes FROM day_notes").all() as {
    day: string;
    notes: string;
  }[];
  return {
    exercises: db.prepare(`${EXERCISE} ORDER BY id`).all() as Exercise[],
    entries: entries.map((entry) => ({
      ...entry,
      sets: withoutEntryId(setsByEntry.get(entry.id)),
    })),
    cardio: db.prepare(`${CARDIO} ORDER BY day, id`).all() as Cardio[],
    weighIns: db.prepare(`${WEIGH_IN} ORDER BY day, id`).all() as WeighIn[],
    dayNotes: Object.fromEntries(dayNotes.map(({ day, notes }) => [day, notes])),
  };
}

function withoutEntryId(sets: (EntrySet & { entryId: number })[] = []): EntrySet[] {
  return sets.map(({ weight, reps, duration }) => ({ weight, reps, duration }));
}

function getExercise(db: DatabaseSync, id: number) {
  return db.prepare(`${EXERCISE} WHERE id = ?`).get(id) as Exercise | undefined;
}

export function createExercise(db: DatabaseSync, exercise: Omit<Exercise, "id">) {
  const { lastInsertRowid } = catchDuplicateName(() =>
    db
      .prepare("INSERT INTO exercises (name, kind, notes) VALUES (?, ?, ?)")
      .run(exercise.name, exercise.kind, exercise.notes || null),
  );
  return getExercise(db, Number(lastInsertRowid)) as Exercise;
}

/** Renames an exercise and replaces its note. Its kind is changed by hand, outside the app. */
export function updateExercise(
  db: DatabaseSync,
  id: number,
  exercise: Pick<Exercise, "name" | "notes">,
) {
  catchDuplicateName(() =>
    db
      .prepare("UPDATE exercises SET name = ?, notes = ? WHERE id = ?")
      .run(exercise.name, exercise.notes || null, id),
  );
  return getExercise(db, id);
}

function catchDuplicateName<T>(run: () => T): T {
  try {
    return run();
  } catch (error) {
    if ((error as { errcode?: number }).errcode === SQLITE_CONSTRAINT_UNIQUE) {
      throw new DuplicateNameError();
    }
    throw error;
  }
}

function getEntry(db: DatabaseSync, id: number): Entry | undefined {
  const entry = db.prepare(`${ENTRY} WHERE id = ?`).get(id) as Omit<Entry, "sets"> | undefined;
  if (!entry) return undefined;
  const sets = db.prepare(`${SET} WHERE entry_id = ? ORDER BY position`).all(id) as (EntrySet & {
    entryId: number;
  })[];
  return { ...entry, sets: withoutEntryId(sets) };
}

export function createEntry(db: DatabaseSync, entry: Omit<Entry, "id">) {
  return transaction(db, () => {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO entries (exercise_id, day, notes) VALUES (?, ?, ?)")
      .run(entry.exerciseId, entry.day, entry.notes || null);
    const id = Number(lastInsertRowid);
    insertSets(db, id, entry.sets);
    return getEntry(db, id) as Entry;
  });
}

/** Replaces an entry, including all of its sets. */
export function updateEntry(db: DatabaseSync, id: number, entry: Omit<Entry, "id">) {
  return transaction(db, () => {
    const { changes } = db
      .prepare("UPDATE entries SET exercise_id = ?, day = ?, notes = ? WHERE id = ?")
      .run(entry.exerciseId, entry.day, entry.notes || null, id);
    if (!changes) return undefined;
    db.prepare("DELETE FROM sets WHERE entry_id = ?").run(id);
    insertSets(db, id, entry.sets);
    return getEntry(db, id);
  });
}

function insertSets(db: DatabaseSync, entryId: number, sets: EntrySet[]) {
  const insert = db.prepare(
    "INSERT INTO sets (entry_id, position, weight_lb, reps, duration_s) VALUES (?, ?, ?, ?, ?)",
  );
  sets.forEach((set, i) => {
    insert.run(entryId, i + 1, set.weight, set.reps, set.duration);
  });
}

export function deleteEntry(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM entries WHERE id = ?").run(id).changes > 0;
}

function getCardio(db: DatabaseSync, id: number) {
  return db.prepare(`${CARDIO} WHERE id = ?`).get(id) as Cardio | undefined;
}

function cardioValues(cardio: Omit<Cardio, "id">) {
  return [
    cardio.machine,
    cardio.day,
    cardio.duration,
    cardio.level,
    cardio.steps,
    cardio.distance,
    cardio.speed,
    cardio.incline,
    cardio.notes || null,
  ];
}

export function createCardio(db: DatabaseSync, cardio: Omit<Cardio, "id">) {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO cardio (machine, day, duration_s, level, steps, distance_mi, speed_mph,
        incline_pct, notes) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(...cardioValues(cardio));
  return getCardio(db, Number(lastInsertRowid)) as Cardio;
}

export function updateCardio(db: DatabaseSync, id: number, cardio: Omit<Cardio, "id">) {
  const { changes } = db
    .prepare(
      `UPDATE cardio SET machine = ?, day = ?, duration_s = ?, level = ?, steps = ?,
        distance_mi = ?, speed_mph = ?, incline_pct = ?, notes = ? WHERE id = ?`,
    )
    .run(...cardioValues(cardio), id);
  return changes ? getCardio(db, id) : undefined;
}

export function deleteCardio(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM cardio WHERE id = ?").run(id).changes > 0;
}

function getWeighIn(db: DatabaseSync, id: number) {
  return db.prepare(`${WEIGH_IN} WHERE id = ?`).get(id) as WeighIn | undefined;
}

export function createWeighIn(db: DatabaseSync, weighIn: Omit<WeighIn, "id">) {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO weigh_ins (day, weight_lb, notes) VALUES (?, ?, ?)")
    .run(weighIn.day, weighIn.weight, weighIn.notes || null);
  return getWeighIn(db, Number(lastInsertRowid)) as WeighIn;
}

export function updateWeighIn(db: DatabaseSync, id: number, weighIn: Omit<WeighIn, "id">) {
  const { changes } = db
    .prepare("UPDATE weigh_ins SET day = ?, weight_lb = ?, notes = ? WHERE id = ?")
    .run(weighIn.day, weighIn.weight, weighIn.notes || null, id);
  return changes ? getWeighIn(db, id) : undefined;
}

export function deleteWeighIn(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM weigh_ins WHERE id = ?").run(id).changes > 0;
}

/** Sets the day's note, or removes it when the note is empty. */
export function setDayNote(db: DatabaseSync, day: string, notes: string) {
  if (notes) {
    db.prepare(
      `INSERT INTO day_notes (day, notes) VALUES (?, ?)
        ON CONFLICT (day) DO UPDATE SET notes = excluded.notes`,
    ).run(day, notes);
  } else {
    db.prepare("DELETE FROM day_notes WHERE day = ?").run(day);
  }
}
