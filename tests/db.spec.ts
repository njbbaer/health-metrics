import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, test } from "@playwright/test";
import {
  createCardio,
  createEntry,
  createExercise,
  createWeighIn,
  DuplicateNameError,
  deleteCardio,
  deleteEntry,
  deleteWeighIn,
  loadData,
  openDb,
  runSql,
  setDayNote,
  updateCardio,
  updateEntry,
  updateExercise,
  updateWeighIn,
} from "../server/db.ts";

const curl = { name: "Bicep Curl", kind: "weighted", notes: "" } as const;
const set = (weight: number | null, reps: number) => ({ weight, reps, duration: null });

test("migrations run once, and a reopened database keeps its data", () => {
  const dir = mkdtempSync(join(tmpdir(), "health-metrics-"));
  try {
    const path = join(dir, "health.db");
    const db = openDb(path);
    createExercise(db, curl);
    db.close();

    const reopened = openDb(path);
    expect(reopened.prepare("PRAGMA user_version").get()).toEqual({ user_version: 12 });
    expect(loadData(reopened).exercises.map((e) => e.name)).toEqual(["Bicep Curl"]);
    reopened.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("columns reject values of the wrong type", () => {
  const db = openDb(":memory:");
  const exercise = createExercise(db, curl);
  expect(() =>
    createEntry(db, {
      exerciseId: exercise.id,
      day: "2026-11-27",
      notes: "",
      sets: [set(30, 8.5)],
    }),
  ).toThrow(/cannot store REAL value in INTEGER column/);
  expect(loadData(db).entries).toEqual([]);
});

test("days must be real dates", () => {
  const db = openDb(":memory:");
  for (const day of ["2026-02-30", "11/27/2026", ""]) {
    expect(() => createWeighIn(db, { day, weight: 182, notes: "" })).toThrow(/CHECK constraint/);
  }
});

test("exercise names are unique regardless of case", () => {
  const db = openDb(":memory:");
  createExercise(db, curl);
  const pushdown = createExercise(db, { name: "Tricep Pushdown", kind: "weighted", notes: "" });
  expect(() => createExercise(db, { ...curl, name: "bicep curl" })).toThrow(DuplicateNameError);
  expect(() => updateExercise(db, pushdown.id, { name: "BICEP CURL", notes: "" })).toThrow(
    DuplicateNameError,
  );
  expect(updateExercise(db, pushdown.id, { name: "Rope Pushdown", notes: "Rope" })).toEqual({
    id: pushdown.id,
    name: "Rope Pushdown",
    kind: "weighted",
    notes: "Rope",
    practice: 0,
    plateSides: 0,
    oneSided: false,
    strain: 0,
    hidden: false,
    glyph: null,
    photo: null,
    tips: [],
    muscles: [],
  });
  expect(updateExercise(db, 999, { name: "Nothing", notes: "" })).toBeUndefined();
});

test("saving an entry replaces its sets, and deleting removes them", () => {
  const db = openDb(":memory:");
  const exercise = createExercise(db, curl);
  const entry = createEntry(db, {
    exerciseId: exercise.id,
    day: "2026-11-27",
    notes: "Felt strong",
    sets: [set(30, 10), set(30, 9), set(25, 10)],
  });
  expect(entry.sets).toEqual([set(30, 10), set(30, 9), set(25, 10)]);

  const updated = updateEntry(db, entry.id, { ...entry, notes: "", sets: [set(35, 8)] });
  expect(updated).toEqual({ ...entry, notes: "", sets: [set(35, 8)] });
  expect(loadData(db).entries).toEqual([updated]);
  expect(db.prepare("SELECT count(*) AS n FROM sets").get()).toEqual({ n: 1 });

  expect(deleteEntry(db, entry.id)).toBe(true);
  expect(deleteEntry(db, entry.id)).toBe(false);
  expect(db.prepare("SELECT count(*) AS n FROM sets").get()).toEqual({ n: 0 });
  expect(updateEntry(db, entry.id, entry)).toBeUndefined();
});

test("an entry needs an existing exercise", () => {
  const db = openDb(":memory:");
  expect(() =>
    createEntry(db, { exerciseId: 999, day: "2026-11-27", notes: "", sets: [] }),
  ).toThrow(/FOREIGN KEY constraint/);
});

test("saving a cardio session replaces its intervals, and deleting removes them", () => {
  const db = openDb(":memory:");
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  const session = createCardio(db, {
    machine: "stairstepper",
    day: "2026-11-27",
    duration: 1500,
    intervals: [level(0, 8), level(600, 10)],
    notes: "",
  });
  expect(session.intervals).toEqual([level(0, 8), level(600, 10)]);

  const treadmill = {
    ...session,
    machine: "treadmill" as const,
    intervals: [{ start: 0, level: null, speed: 3.3, incline: 10 }],
  };
  expect(updateCardio(db, session.id, treadmill)).toEqual(treadmill);
  expect(loadData(db).cardio).toEqual([treadmill]);
  expect(db.prepare("SELECT count(*) AS n FROM cardio_intervals").get()).toEqual({ n: 1 });

  expect(deleteCardio(db, session.id)).toBe(true);
  expect(loadData(db).cardio).toEqual([]);
  expect(db.prepare("SELECT count(*) AS n FROM cardio_intervals").get()).toEqual({ n: 0 });
  expect(updateCardio(db, session.id, treadmill)).toBeUndefined();
});

test("cardio sessions from before intervals become one interval each", () => {
  const dir = mkdtempSync(join(tmpdir(), "health-metrics-"));
  try {
    const path = join(dir, "health.db");
    const old = new DatabaseSync(path);
    old.exec(readFileSync(new URL("../migrations/001-initial.sql", import.meta.url), "utf8"));
    old.exec(`PRAGMA user_version = 1;
      INSERT INTO cardio (machine, day, duration_s, level, steps, notes)
        VALUES ('stairstepper', '2026-11-27', 2100, 7, 2076, 'Easy');
      INSERT INTO cardio (machine, day, duration_s, distance_mi, speed_mph, incline_pct)
        VALUES ('treadmill', '2026-11-28', 3600, 5.67, 6, 0);`);
    old.close();

    const db = openDb(path);
    expect(loadData(db).cardio).toEqual([
      {
        id: 1,
        machine: "stairstepper",
        day: "2026-11-27",
        duration: 2100,
        intervals: [{ start: 0, level: 7, speed: null, incline: null }],
        notes: "Easy",
        createdAt: expect.any(String),
      },
      {
        id: 2,
        machine: "treadmill",
        day: "2026-11-28",
        duration: 3600,
        intervals: [{ start: 0, level: null, speed: 6, incline: 0 }],
        notes: "",
        createdAt: expect.any(String),
      },
    ]);
    db.close();
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("an exercise's muscles load most worked first, with their sizes", () => {
  const db = openDb(":memory:");
  const { id } = createExercise(db, curl);
  db.exec(`INSERT INTO muscles (name, importance, size) VALUES ('Biceps', 1.25, 0.15),
      ('Brachialis', 0.75, 0.1), ('Forearms', 1, 0.15);
    INSERT INTO exercise_muscles (exercise_id, muscle_id, fraction)
      VALUES (${id}, 1, 0.75), (${id}, 2, 1), (${id}, 3, 0.75);`);
  const { muscles, exercises } = loadData(db);
  expect(muscles).toEqual([
    { id: 1, name: "Biceps", importance: 1.25, size: 0.15 },
    { id: 2, name: "Brachialis", importance: 0.75, size: 0.1 },
    { id: 3, name: "Forearms", importance: 1, size: 0.15 },
  ]);
  expect(exercises[0].muscles).toEqual([
    { muscleId: 2, fraction: 1 },
    { muscleId: 1, fraction: 0.75 },
    { muscleId: 3, fraction: 0.75 },
  ]);
  expect(() => db.exec("UPDATE exercise_muscles SET fraction = 1.5")).toThrow(/CHECK constraint/);
  db.exec("UPDATE exercises SET practice = 0.15");
  expect(loadData(db).exercises[0].practice).toBe(0.15);
  expect(() => db.exec("UPDATE exercises SET practice = 1.5")).toThrow(/CHECK constraint/);
  db.exec("UPDATE exercises SET one_sided = 1, strain = 0.5");
  expect(loadData(db).exercises[0]).toMatchObject({ oneSided: true, strain: 0.5 });
  expect(() => db.exec("UPDATE exercises SET strain = 1.5")).toThrow(/CHECK constraint/);
});

test("weigh-ins are created, updated, and deleted", () => {
  const db = openDb(":memory:");
  const weighIn = createWeighIn(db, { day: "2026-11-27", weight: 182.4, notes: "After coffee" });
  expect(updateWeighIn(db, weighIn.id, { ...weighIn, weight: 182.2 })).toEqual({
    ...weighIn,
    weight: 182.2,
  });
  expect(deleteWeighIn(db, weighIn.id)).toBe(true);
  expect(loadData(db).weighIns).toEqual([]);
});

test("weight targets load in day order, with one per day", () => {
  const db = openDb(":memory:");
  db.exec(`INSERT INTO weight_targets (day, rate_lb_per_week)
    VALUES ('2026-12-12', -0.5), ('2026-11-27', 0)`);
  expect(loadData(db).weightTargets).toEqual([
    { day: "2026-11-27", rate: 0 },
    { day: "2026-12-12", rate: -0.5 },
  ]);
  expect(() =>
    db.exec("INSERT INTO weight_targets (day, rate_lb_per_week) VALUES ('2026-12-12', -0.75)"),
  ).toThrow(/UNIQUE constraint/);
});

test("a day note is set, changed, and removed when empty", () => {
  const db = openDb(":memory:");
  setDayNote(db, "2026-11-27", "Sick");
  setDayNote(db, "2026-11-27", "Deload week");
  expect(loadData(db).dayNotes).toEqual({ "2026-11-27": "Deload week" });
  setDayNote(db, "2026-11-27", "");
  expect(loadData(db).dayNotes).toEqual({});
});

test("empty notes are stored as NULL", () => {
  const db = openDb(":memory:");
  const exercise = createExercise(db, curl);
  createEntry(db, { exerciseId: exercise.id, day: "2026-11-27", notes: "", sets: [] });
  createWeighIn(db, { day: "2026-11-27", weight: 182, notes: "" });
  const stored = db
    .prepare(
      `SELECT (SELECT notes FROM exercises) AS exercise, (SELECT notes FROM entries) AS entry,
        (SELECT notes FROM weigh_ins) AS weighIn`,
    )
    .get();
  expect(stored).toEqual({ exercise: null, entry: null, weighIn: null });
});

test("SQL runs each statement in one transaction and gives what each returned", () => {
  const db = openDb(":memory:");
  expect(
    runSql(
      db,
      `-- A new exercise
      INSERT INTO exercises (name, kind) VALUES ('Curl; seated', 'weighted');
      SELECT name, kind FROM exercises; -- and what's there now
      `,
    ),
  ).toEqual([{ changes: 1 }, [{ name: "Curl; seated", kind: "weighted" }]]);
  expect(() =>
    runSql(db, "INSERT INTO exercises (name, kind) VALUES ('Row', 'weighted'); SELEC 1"),
  ).toThrow(/syntax error/);
  expect(() =>
    runSql(db, "INSERT INTO entries (exercise_id, day) VALUES (99, '2026-12-01')"),
  ).toThrow(/FOREIGN KEY/);
  expect(runSql(db, "SELECT name FROM exercises")).toEqual([[{ name: "Curl; seated" }]]);
});
