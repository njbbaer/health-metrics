import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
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
  setDayNote,
  updateCardio,
  updateEntry,
  updateExercise,
  updateWeighIn,
} from "../db.ts";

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
    expect(reopened.prepare("PRAGMA user_version").get()).toEqual({ user_version: 1 });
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
    icon: null,
    photo: null,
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

test("cardio sessions are created, updated, and deleted", () => {
  const db = openDb(":memory:");
  const session = createCardio(db, {
    machine: "stairstepper",
    day: "2026-11-27",
    duration: 1500,
    level: 8,
    steps: 1870,
    distance: null,
    speed: null,
    incline: null,
    notes: "",
  });
  const treadmill = {
    ...session,
    machine: "treadmill",
    level: null,
    steps: null,
    distance: 1.1,
    speed: 3.3,
    incline: 10,
  } as const;
  expect(updateCardio(db, session.id, treadmill)).toEqual(treadmill);
  expect(loadData(db).cardio).toEqual([treadmill]);
  expect(deleteCardio(db, session.id)).toBe(true);
  expect(loadData(db).cardio).toEqual([]);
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
