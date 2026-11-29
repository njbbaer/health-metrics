import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import type {
  Cardio,
  CardioInput,
  CardioInterval,
  Entry,
  EntryInput,
  EntrySet,
  Exercise,
  ExerciseInput,
  ImageKind,
  WeighIn,
  WeighInInput,
} from "./schemas.ts";

const MIGRATIONS = new URL("migrations/", import.meta.url);
const SQLITE_CONSTRAINT_UNIQUE = 2067;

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
const EXERCISE = `SELECT id, name, kind, coalesce(notes, '') AS notes,
  (SELECT created_at FROM exercise_images WHERE exercise_id = exercises.id AND kind = 'icon') AS icon,
  (SELECT created_at FROM exercise_images WHERE exercise_id = exercises.id AND kind = 'photo') AS photo
  FROM exercises`;
const ENTRY = `SELECT id, exercise_id AS exerciseId, day, coalesce(notes, '') AS notes,
  created_at AS createdAt FROM entries`;
const SET =
  "SELECT entry_id AS entryId, weight_lb AS weight, reps, duration_s AS duration FROM sets";
const CARDIO = `SELECT id, machine, day, duration_s AS duration, coalesce(notes, '') AS notes,
  created_at AS createdAt FROM cardio`;
const INTERVAL = `SELECT cardio_id AS cardioId, start_s AS start, level, speed_mph AS speed,
  incline_pct AS incline FROM cardio_intervals`;
const WEIGH_IN = `SELECT id, day, weight_lb AS weight, coalesce(notes, '') AS notes,
  created_at AS createdAt FROM weigh_ins`;

export function loadData(db: DatabaseSync): Data {
  const sets = db.prepare(`${SET} ORDER BY entry_id, position`).all() as (EntrySet & {
    entryId: number;
  })[];
  const setsByEntry = Map.groupBy(sets, (set) => set.entryId);
  const entries = db.prepare(`${ENTRY} ORDER BY day, id`).all() as Omit<Entry, "sets">[];
  const intervals = db
    .prepare(`${INTERVAL} ORDER BY cardio_id, start_s`)
    .all() as (CardioInterval & { cardioId: number })[];
  const intervalsByCardio = Map.groupBy(intervals, (interval) => interval.cardioId);
  const cardio = db.prepare(`${CARDIO} ORDER BY day, id`).all() as Omit<Cardio, "intervals">[];
  const dayNotes = db.prepare("SELECT day, notes FROM day_notes").all() as {
    day: string;
    notes: string;
  }[];
  return {
    exercises: (db.prepare(`${EXERCISE} ORDER BY id`).all() as Exercise[]).map(withImageUrls),
    entries: entries.map((entry) => ({
      ...entry,
      sets: withoutEntryId(setsByEntry.get(entry.id)),
    })),
    cardio: cardio.map(
      (session) =>
        ({ ...session, intervals: withoutCardioId(intervalsByCardio.get(session.id)) }) as Cardio,
    ),
    weighIns: db.prepare(`${WEIGH_IN} ORDER BY day, id`).all() as WeighIn[],
    dayNotes: Object.fromEntries(dayNotes.map(({ day, notes }) => [day, notes])),
  };
}

function withoutEntryId(sets: (EntrySet & { entryId: number })[] = []): EntrySet[] {
  return sets.map(({ weight, reps, duration }) => ({ weight, reps, duration }));
}

function withoutCardioId(
  intervals: (CardioInterval & { cardioId: number })[] = [],
): CardioInterval[] {
  return intervals.map(
    ({ start, level, speed, incline }) => ({ start, level, speed, incline }) as CardioInterval,
  );
}

export function getExercise(db: DatabaseSync, id: number) {
  const exercise = db.prepare(`${EXERCISE} WHERE id = ?`).get(id) as Exercise | undefined;
  return exercise && withImageUrls(exercise);
}

// Turns each image's saved time into the URL it's served at. A replaced image gets a new URL,
// so browsers can cache images for good.
function withImageUrls(exercise: Exercise): Exercise {
  const url = (kind: ImageKind) => {
    const savedAt = exercise[kind];
    return savedAt && `/api/exercises/${exercise.id}/images/${kind}?v=${Date.parse(savedAt)}`;
  };
  return { ...exercise, icon: url("icon"), photo: url("photo") };
}

export function createExercise(db: DatabaseSync, exercise: ExerciseInput) {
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

export function createEntry(db: DatabaseSync, entry: EntryInput) {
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
export function updateEntry(db: DatabaseSync, id: number, entry: EntryInput) {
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

function getCardio(db: DatabaseSync, id: number): Cardio | undefined {
  const session = db.prepare(`${CARDIO} WHERE id = ?`).get(id) as
    | Omit<Cardio, "intervals">
    | undefined;
  if (!session) return undefined;
  const intervals = db
    .prepare(`${INTERVAL} WHERE cardio_id = ? ORDER BY start_s`)
    .all(id) as (CardioInterval & { cardioId: number })[];
  return { ...session, intervals: withoutCardioId(intervals) } as Cardio;
}

export function createCardio(db: DatabaseSync, cardio: CardioInput) {
  return transaction(db, () => {
    const { lastInsertRowid } = db
      .prepare("INSERT INTO cardio (machine, day, duration_s, notes) VALUES (?, ?, ?, ?)")
      .run(cardio.machine, cardio.day, cardio.duration, cardio.notes || null);
    const id = Number(lastInsertRowid);
    insertIntervals(db, id, cardio.intervals);
    return getCardio(db, id) as Cardio;
  });
}

/** Replaces a cardio session, including all of its intervals. */
export function updateCardio(db: DatabaseSync, id: number, cardio: CardioInput) {
  return transaction(db, () => {
    const { changes } = db
      .prepare("UPDATE cardio SET machine = ?, day = ?, duration_s = ?, notes = ? WHERE id = ?")
      .run(cardio.machine, cardio.day, cardio.duration, cardio.notes || null, id);
    if (!changes) return undefined;
    db.prepare("DELETE FROM cardio_intervals WHERE cardio_id = ?").run(id);
    insertIntervals(db, id, cardio.intervals);
    return getCardio(db, id);
  });
}

function insertIntervals(db: DatabaseSync, cardioId: number, intervals: CardioInterval[]) {
  const insert = db.prepare(
    `INSERT INTO cardio_intervals (cardio_id, start_s, level, speed_mph, incline_pct)
      VALUES (?, ?, ?, ?, ?)`,
  );
  for (const { start, level, speed, incline } of intervals) {
    insert.run(cardioId, start, level, speed, incline);
  }
}

export function deleteCardio(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM cardio WHERE id = ?").run(id).changes > 0;
}

function getWeighIn(db: DatabaseSync, id: number) {
  return db.prepare(`${WEIGH_IN} WHERE id = ?`).get(id) as WeighIn | undefined;
}

export function createWeighIn(db: DatabaseSync, weighIn: WeighInInput) {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO weigh_ins (day, weight_lb, notes) VALUES (?, ?, ?)")
    .run(weighIn.day, weighIn.weight, weighIn.notes || null);
  return getWeighIn(db, Number(lastInsertRowid)) as WeighIn;
}

export function updateWeighIn(db: DatabaseSync, id: number, weighIn: WeighInInput) {
  const { changes } = db
    .prepare("UPDATE weigh_ins SET day = ?, weight_lb = ?, notes = ? WHERE id = ?")
    .run(weighIn.day, weighIn.weight, weighIn.notes || null, id);
  return changes ? getWeighIn(db, id) : undefined;
}

export function deleteWeighIn(db: DatabaseSync, id: number) {
  return db.prepare("DELETE FROM weigh_ins WHERE id = ?").run(id).changes > 0;
}

/** Stores an exercise's icon or photo, replacing any it had, and returns the exercise. */
export function setImage(
  db: DatabaseSync,
  exerciseId: number,
  kind: ImageKind,
  image: Uint8Array,
  contentType: string,
) {
  db.prepare(
    `INSERT INTO exercise_images (exercise_id, kind, image, content_type) VALUES (?, ?, ?, ?)
      ON CONFLICT (exercise_id, kind) DO UPDATE SET image = excluded.image,
        content_type = excluded.content_type, created_at = excluded.created_at`,
  ).run(exerciseId, kind, image, contentType);
  return getExercise(db, exerciseId) as Exercise;
}

export function getImage(db: DatabaseSync, exerciseId: number, kind: ImageKind) {
  return db
    .prepare(
      "SELECT image, content_type AS contentType FROM exercise_images WHERE exercise_id = ? AND kind = ?",
    )
    .get(exerciseId, kind) as { image: Uint8Array; contentType: string } | undefined;
}

export function deleteImage(db: DatabaseSync, exerciseId: number, kind: ImageKind) {
  return (
    db
      .prepare("DELETE FROM exercise_images WHERE exercise_id = ? AND kind = ?")
      .run(exerciseId, kind).changes > 0
  );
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
