import { readdirSync, readFileSync } from "node:fs";
import { DatabaseSync, type SQLOutputValue } from "node:sqlite";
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
  Muscle,
  WeighIn,
  WeighInInput,
  WeightTarget,
} from "./schemas.ts";
import { SQL_FUNCTIONS } from "./sql-functions.ts";

const MIGRATIONS = new URL("../migrations/", import.meta.url);
const SQLITE_CONSTRAINT_UNIQUE = 2067;

export type Data = {
  muscles: Muscle[];
  exercises: Exercise[];
  entries: Entry[];
  cardio: Cardio[];
  weighIns: WeighIn[];
  weightTargets: WeightTarget[];
  dayNotes: Record<string, string>;
};

export class DuplicateNameError extends Error {}

export function openDb(path: string) {
  const db = new DatabaseSync(path);
  db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
  migrate(db);
  addFunctions(db);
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

// Adds the app's SQL functions, each given the data as it is when it's called.
function addFunctions(db: DatabaseSync) {
  for (const { name, args, call } of SQL_FUNCTIONS) {
    db.function(name, { varargs: true }, (...values) => {
      if (values.length !== args.length) throw new Error(`Call ${name}(${args.join(", ")})`);
      const result = call(loadData(db), ...values);
      return result !== null && typeof result === "object" ? JSON.stringify(result) : result;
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

// Images are stored as blobs, which would be long and useless as JSON.
export function blobSizes(_key: string, value: unknown) {
  return value instanceof Uint8Array ? `<${value.length}-byte blob>` : value;
}

/** Runs each statement in `sql`, all in one transaction, and returns what each gave. */
export function runSql(db: DatabaseSync, sql: string) {
  return transaction(db, () => {
    const results = [];
    let rest = sql;
    for (;;) {
      const statement = firstStatement(db, rest);
      if (!statement) return results;
      rest = rest.slice(statement.sourceSQL.length);
      results.push(
        statement.columns().length ? statement.all() : { changes: statement.run().changes },
      );
    }
  });
}

// SQLite prepares only the first statement in the text it's given, and its source is the text
// that statement took up. Null when only spaces and comments are left.
function firstStatement(db: DatabaseSync, sql: string) {
  try {
    return db.prepare(sql);
  } catch (error) {
    if ((error as { code?: string }).code === "ERR_INVALID_ARG_VALUE") return null;
    throw error;
  }
}

// Columns get the frontend's names, and missing notes come back as "". An exercise's tips and
// muscles, an entry's sets, and a session's intervals come back in order as JSON arrays.
const EXERCISE = `SELECT id, name, kind, coalesce(notes, '') AS notes,
  minutes_per_set AS minutesPerSet, practice, plate_sides AS plateSides, hidden, glyph,
  (SELECT created_at FROM exercise_images WHERE exercise_id = exercises.id AND kind = 'icon') AS icon,
  (SELECT created_at FROM exercise_images WHERE exercise_id = exercises.id AND kind = 'photo') AS photo,
  (SELECT json_group_array(json_object('id', tips.id, 'text', tips.text) ORDER BY tips.id)
    FROM tips WHERE exercise_id = exercises.id AND dismissed_at IS NULL) AS tips,
  (SELECT json_group_array(json_object('muscleId', muscle_id, 'fraction', fraction)
    ORDER BY fraction DESC, muscle_id) FROM exercise_muscles WHERE exercise_id = exercises.id)
    AS muscles
  FROM exercises`;
const ENTRY = `SELECT id, exercise_id AS exerciseId, day, coalesce(notes, '') AS notes,
  created_at AS createdAt,
  (SELECT json_group_array(json_object('weight', weight_lb, 'reps', reps, 'duration', duration_s)
    ORDER BY position) FROM sets WHERE entry_id = entries.id) AS sets
  FROM entries`;
const CARDIO = `SELECT id, machine, day, duration_s AS duration, coalesce(notes, '') AS notes,
  created_at AS createdAt,
  (SELECT json_group_array(json_object('start', start_s, 'level', level, 'speed', speed_mph,
    'incline', incline_pct) ORDER BY start_s) FROM cardio_intervals WHERE cardio_id = cardio.id)
    AS intervals
  FROM cardio`;
const WEIGH_IN = `SELECT id, day, weight_lb AS weight, coalesce(notes, '') AS notes,
  created_at AS createdAt FROM weigh_ins`;

type Row = Record<string, SQLOutputValue>;

function toExercise({ hidden, tips, muscles, ...exercise }: Row) {
  return withImageUrls({
    ...exercise,
    hidden: hidden === 1,
    tips: JSON.parse(tips as string),
    muscles: JSON.parse(muscles as string),
  } as Exercise);
}

function toEntry({ sets, ...entry }: Row) {
  return { ...entry, sets: JSON.parse(sets as string) } as Entry;
}

function toCardio({ intervals, ...session }: Row) {
  return { ...session, intervals: JSON.parse(intervals as string) } as Cardio;
}

export function loadData(db: DatabaseSync): Data {
  const dayNotes = db.prepare("SELECT day, notes FROM day_notes").all() as {
    day: string;
    notes: string;
  }[];
  return {
    muscles: db.prepare("SELECT id, name, importance FROM muscles ORDER BY id").all() as Muscle[],
    exercises: db.prepare(`${EXERCISE} ORDER BY id`).all().map(toExercise),
    entries: db.prepare(`${ENTRY} ORDER BY day, id`).all().map(toEntry),
    cardio: db.prepare(`${CARDIO} ORDER BY day, id`).all().map(toCardio),
    weighIns: db.prepare(`${WEIGH_IN} ORDER BY day, id`).all() as WeighIn[],
    weightTargets: db
      .prepare("SELECT day, rate_lb_per_week AS rate FROM weight_targets ORDER BY day")
      .all() as WeightTarget[],
    dayNotes: Object.fromEntries(dayNotes.map(({ day, notes }) => [day, notes])),
  };
}

export function getExercise(db: DatabaseSync, id: number) {
  const row = db.prepare(`${EXERCISE} WHERE id = ?`).get(id);
  return row && toExercise(row);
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

/** Adds a tip to an exercise and returns the exercise. */
export function addTip(db: DatabaseSync, exerciseId: number, text: string) {
  db.prepare("INSERT INTO tips (exercise_id, text) VALUES (?, ?)").run(exerciseId, text);
  return getExercise(db, exerciseId) as Exercise;
}

/** Marks a tip dismissed, or leaves it be if it already is. False when there's no such tip. */
export function dismissTip(db: DatabaseSync, id: number) {
  return (
    db
      .prepare(
        `UPDATE tips SET dismissed_at = coalesce(dismissed_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
          WHERE id = ?`,
      )
      .run(id).changes > 0
  );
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

function getEntry(db: DatabaseSync, id: number) {
  const row = db.prepare(`${ENTRY} WHERE id = ?`).get(id);
  return row && toEntry(row);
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

function getCardio(db: DatabaseSync, id: number) {
  const row = db.prepare(`${CARDIO} WHERE id = ?`).get(id);
  return row && toCardio(row);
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

/** Stores a photo sent in the chat and returns its id. */
export function addChatPhoto(db: DatabaseSync, image: Uint8Array, contentType: string) {
  const { lastInsertRowid } = db
    .prepare("INSERT INTO chat_photos (image, content_type) VALUES (?, ?)")
    .run(image, contentType);
  return Number(lastInsertRowid);
}

export function getChatPhoto(db: DatabaseSync, id: number) {
  return db
    .prepare("SELECT image, content_type AS contentType FROM chat_photos WHERE id = ?")
    .get(id) as { image: Uint8Array; contentType: string } | undefined;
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
