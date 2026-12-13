import type { DatabaseSync } from "node:sqlite";
import {
  createCardio,
  createEntry,
  createExercise,
  createWeighIn,
  setDayNote,
} from "../server/db.ts";
import type { EntrySet, Kind } from "../server/schemas.ts";
import { isoDay } from "./helpers.ts";

const s = (weight: number | null, reps: number): EntrySet => ({ weight, reps, duration: null });
const t = (duration: number): EntrySet => ({ weight: null, reps: null, duration });

const EXERCISES: [string, Kind, string][] = [
  ["Lat Pulldown", "weighted", "Seat 4"],
  ["Incline DB Press", "weighted", ""],
  ["Seated Cable Row", "weighted", ""],
  ["Leg Press", "weighted", "Seat 6, feet high"],
  ["Pull-up", "bodyweight", ""],
  ["Plank", "timed", ""],
  ["Bicep Curl", "weighted", ""],
  ["Tricep Pushdown", "weighted", "Rope"],
  ["Leg Extension", "weighted", ""],
  ["Assisted Dip", "bodyweight", ""],
];

// Each muscle's name and importance.
const MUSCLES: [string, number][] = [
  ["Lats", 1.25],
  ["Biceps", 1.25],
  ["Upper chest", 1.25],
  ["Quads", 1.5],
  ["Glutes", 1.5],
];

// How much a set of each exercise counts for each muscle it works. The others have no muscles.
const WORKED: [string, string, number][] = [
  ["Lat Pulldown", "Lats", 1],
  ["Lat Pulldown", "Biceps", 0.5],
  ["Incline DB Press", "Upper chest", 1],
  ["Leg Press", "Quads", 1],
  ["Leg Press", "Glutes", 0.75],
  ["Bicep Curl", "Biceps", 1],
  ["Leg Extension", "Quads", 1],
];

// Exercise ID, days from today, sets, and note. Entries get IDs 1–13 in this order.
const ENTRIES: [number, number, EntrySet[], string?][] = [
  [1, -9, [s(145, 10), s(145, 9), s(145, 8), s(125, 8)]],
  [3, -9, [s(130, 10), s(130, 10), s(130, 9)]],
  [7, -9, [s(30, 10), s(30, 9), s(25, 10)]],
  [2, -6, [s(55, 10), s(55, 9), s(55, 7)]],
  [8, -6, [s(60, 12), s(60, 11), s(60, 10), s(50, 10)]],
  [5, -6, [s(null, 10), s(null, 8), s(null, 7)]],
  [4, -4, [s(270, 12), s(270, 12), s(270, 10)]],
  [9, -4, [s(110, 12), s(110, 11), s(110, 10)]],
  [6, -4, [t(60), t(60), t(45)]],
  [1, -2, [s(150, 10), s(150, 9), s(150, 8), s(130, 8)], "Left elbow felt off"],
  [3, -2, [s(135, 10), s(135, 9), s(135, 9)]],
  [7, -2, [s(30, 10), s(30, 10), s(30, 8)]],
  [10, -6, [s(-50, 10), s(-50, 9), s(-50, 8)]],
];

/** Fills an empty database with the fake history the browser tests expect. */
export function seed(db: DatabaseSync) {
  for (const [name, kind, notes] of EXERCISES) createExercise(db, { name, kind, notes });
  const addMuscle = db.prepare("INSERT INTO muscles (name, importance) VALUES (?, ?)");
  for (const [name, importance] of MUSCLES) addMuscle.run(name, importance);
  const work = db.prepare(`INSERT INTO exercise_muscles (exercise_id, muscle_id, fraction)
    SELECT exercises.id, muscles.id, ? FROM exercises, muscles
    WHERE exercises.name = ? AND muscles.name = ?`);
  for (const [exercise, muscle, fraction] of WORKED) work.run(fraction, exercise, muscle);
  for (const [exerciseId, offset, sets, notes = ""] of ENTRIES) {
    createEntry(db, { exerciseId, day: isoDay(offset), notes, sets });
  }
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  createCardio(db, {
    machine: "treadmill",
    day: isoDay(-9),
    duration: 1200,
    intervals: [{ start: 0, level: null, speed: 3.3, incline: 10 }],
    notes: "",
  });
  createCardio(db, {
    machine: "stairstepper",
    day: isoDay(-4),
    duration: 1200,
    intervals: [level(0, 8)],
    notes: "",
  });
  // 10 minutes at level 8 and 15 at level 10, which comes to 1,830 steps.
  createCardio(db, {
    machine: "stairstepper",
    day: isoDay(-2),
    duration: 1500,
    intervals: [level(0, 8), level(600, 10)],
    notes: "",
  });
  for (const [offset, weight] of [
    [-9, 183.2],
    [-7, 182.8],
    [-4, 182.6],
    [-2, 182.0],
  ]) {
    createWeighIn(db, { day: isoDay(offset), weight, notes: "" });
  }
  setDayNote(db, isoDay(-4), "Short on sleep");
}
