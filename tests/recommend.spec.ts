import { expect, test } from "@playwright/test";
import type { MuscleWorked } from "../server/schemas.ts";
import { recommendations } from "../static/recommend.js";

const today = "2026-12-07";

const muscle = (id: number, importance = 1, size = 0.5) => ({
  id,
  name: `M${id}`,
  importance,
  size,
});
// Muscles are given as [muscle id, fraction] pairs.
const exercise = (id: number, worked: [number, number][]) => ({
  id,
  name: `E${id}`,
  practice: 0,
  plateSides: 0,
  oneSided: false,
  strain: 0,
  muscles: worked.map(([muscleId, fraction]): MuscleWorked => ({ muscleId, fraction })),
});
const entry = (exerciseId: number, day: string, sets: number) => ({
  exerciseId,
  day,
  sets: Array(sets).fill({ weight: 100, reps: 10, duration: null }),
});
type Db = Parameters<typeof recommendations>[0];

// What the recommendations say about the exercise or muscle with the id.
const exerciseOn = (db: Db, day: string, id: number) =>
  recommendations(db, day).exercises.find((e: { id: number }) => e.id === id);
const muscleOn = (db: Db, day: string, id: number) =>
  recommendations(db, day).muscles.find((m: { id: number }) => m.id === id);

test("a muscle's priority is 1 over 0.25 plus its recent sets per share", () => {
  const db = {
    // Shares are importance over the average, here 1.5 and 0.5.
    muscles: [muscle(1, 3), muscle(2)],
    exercises: [exercise(1, [[1, 1]]), exercise(2, [[2, 0.5]])],
    // A set fades by a factor of e each week.
    entries: [entry(1, today, 4), entry(1, "2026-11-30", 2), entry(2, today, 4)],
  };
  expect(muscleOn(db, today, 1)?.priority).toBeCloseTo(1 / ((4 + 2 * Math.exp(-1)) / 1.5 + 0.25));
  expect(muscleOn(db, today, 2)?.priority).toBeCloseTo(1 / ((0.5 * 4) / 0.5 + 0.25));
});

test("a muscle's recent sets are those up to the day, faded and counted by fraction", () => {
  const db = {
    muscles: [muscle(1)],
    exercises: [exercise(1, [[1, 0.5]])],
    entries: [entry(1, "2026-11-30", 4), entry(1, today, 2), entry(1, "2026-12-08", 6)],
  };
  expect(muscleOn(db, today, 1)?.recentSets).toBeCloseTo(0.5 * (4 * Math.exp(-1) + 2));
});

// An exercise's score before it's divided by its cost.
const benefit = (db: Db, day: string, id: number) => {
  const { score, cost } = exerciseOn(db, day, id) ?? {};
  return score * cost;
};

test("a set costs more for bigger muscles, strain, and a second side", () => {
  const db = {
    muscles: [muscle(1, 1, 1), muscle(2, 1, 0.5)],
    exercises: [
      exercise(1, [
        [1, 1],
        [2, 0.5],
      ]),
      { ...exercise(2, [[2, 1]]), strain: 0.5 },
      { ...exercise(3, [[2, 1]]), oneSided: true },
    ],
    entries: [],
  };
  const costs = [0.7 + 0.4 * 1.25, 0.9 + 0.25, 0.9 + 0.5];
  for (const [i, cost] of costs.entries()) {
    expect(exerciseOn(db, today, i + 1)?.cost).toBeCloseTo(cost);
  }
  expect(exerciseOn(db, today, 3)?.score).toBeCloseTo(1 / 0.25 / 1.4);
});

test("plates cost by the heaviest set the latest time, or 100 lb before the first", () => {
  const lifted = (id: number, exerciseId: number, day: string, ...weights: number[]) => ({
    id,
    exerciseId,
    day,
    sets: weights.map((weight) => ({ weight, reps: 10, duration: null })),
  });
  const db = {
    muscles: [muscle(1)],
    exercises: [{ ...exercise(1, [[1, 1]]), plateSides: 2 }, exercise(2, [[1, 1]])],
    // The app adds an entry for an earlier day to the end.
    entries: [
      lifted(1, 1, "2026-12-04", 150, 180, 160),
      lifted(2, 1, "2026-12-08", 0),
      lifted(3, 2, "2026-12-04", 300),
      lifted(4, 1, "2026-12-01", 200),
    ],
  };
  expect(exerciseOn(db, "2026-11-30", 1)?.cost).toBeCloseTo(0.9 + 0.1);
  expect(exerciseOn(db, today, 1)?.cost).toBeCloseTo(0.9 + 0.18);
  // An empty bar has no plates to load.
  expect(exerciseOn(db, "2026-12-08", 1)?.cost).toBeCloseTo(0.9);
  // Weight that isn't plates doesn't count.
  expect(exerciseOn(db, today, 2)?.cost).toBeCloseTo(0.9);
});

test("an exercise scores by the priorities of the muscles it works, over its cost", () => {
  const db = {
    muscles: [muscle(1, 1.5), muscle(2, 0.5)],
    exercises: [
      exercise(1, [[1, 1]]),
      { ...exercise(2, [[2, 1]]), oneSided: true },
      exercise(3, [[1, 0.5]]),
      exercise(4, []),
    ],
    entries: [] as ReturnType<typeof entry>[],
  };
  // With nothing trained, every muscle is as far from its share, but the second exercise costs
  // more. An exercise that works no muscles isn't scored.
  expect(exerciseOn(db, today, 1)?.score).toBeCloseTo(1 / 0.25 / 0.9);
  expect(exerciseOn(db, today, 2)?.score).toBeCloseTo(1 / 0.25 / 1.4);
  expect(exerciseOn(db, today, 4)?.score).toBeNull();

  // Training a muscle lowers every exercise that works it, by how much each works it. An exercise
  // done today isn't scored again until tomorrow.
  db.entries.push(entry(1, today, 4));
  expect(exerciseOn(db, today, 1)?.score).toBeNull();
  expect(benefit(db, today, 3)).toBeCloseTo(0.5 / (4 / 1.5 + 0.25));
  expect(benefit(db, "2026-12-08", 1)).toBeCloseTo(1 / ((4 * Math.exp(-1 / 7)) / 1.5 + 0.25));
});

test("practice adds a need that only the exercise's own sets meet", () => {
  const db = {
    muscles: [muscle(1)],
    exercises: [
      exercise(1, [[1, 1]]),
      { ...exercise(2, [[1, 1]]), practice: 0.2 },
      { ...exercise(3, []), practice: 0.1 },
    ],
    entries: [entry(1, "2026-11-30", 4)],
  };
  // Another exercise's sets count for the muscle, but not as practice.
  const priority = 1 / (4 * Math.exp(-1) + 0.25);
  expect(benefit(db, today, 1)).toBeCloseTo(priority);
  expect(exerciseOn(db, today, 2)?.practiceNeed).toBeCloseTo(0.2 / 0.25);
  expect(benefit(db, today, 2)).toBeCloseTo(priority + 0.2 / 0.25);
  // Practice is enough for a score without any muscles.
  expect(benefit(db, today, 3)).toBeCloseTo(0.1 / 0.25);

  db.entries.push(entry(2, "2026-11-30", 2));
  expect(exerciseOn(db, today, 2)?.practiceNeed).toBeCloseTo(0.2 / (2 * Math.exp(-1) + 0.25));
});

test("practice is due when its need stands out from the muscles'", () => {
  const db = {
    muscles: [muscle(1)],
    exercises: [
      exercise(1, [[1, 1]]),
      { ...exercise(2, [[1, 1]]), practice: 0.2 },
      { ...exercise(3, [[1, 1]]), practice: 0.05 },
    ],
    entries: [entry(1, today, 4)],
  };
  // The only muscle's priority is about 0.24, so practice stands out from about 0.29.
  expect(exerciseOn(db, today, 1)?.practiceDue).toBe(false);
  expect(exerciseOn(db, today, 2)?.practiceDue).toBe(true);
  expect(exerciseOn(db, today, 3)?.practiceDue).toBe(false);
});

test("a hidden exercise isn't listed and its pills don't count, but its sets still do", () => {
  const db = {
    muscles: [muscle(1), muscle(2)],
    exercises: [
      exercise(1, [[1, 1]]),
      {
        ...exercise(2, [
          [1, 1],
          [2, 1],
        ]),
        hidden: true,
      },
    ],
    entries: [entry(1, today, 4), entry(2, "2026-11-30", 2)],
  };
  const ids = recommendations(db, today).exercises.map((e: { id: number }) => e.id);
  expect(ids).toEqual([1]);
  expect(muscleOn(db, today, 1)?.recentSets).toBeCloseTo(4 + 2 * Math.exp(-1));
  // M2 is far behind, but shows as a pill only on the hidden exercise.
  expect(muscleOn(db, today, 2)?.highlighted).toBe(false);
});

test("exercises come best first with unscored ones last, and muscles by priority", () => {
  const db = {
    muscles: [muscle(1), muscle(2, 2), muscle(3, 0.5)],
    exercises: [
      exercise(1, []),
      exercise(2, [[1, 1]]),
      exercise(3, [[2, 1]]),
      exercise(4, []),
      exercise(
        5,
        [1, 2, 3].map((id): [number, number] => [id, 1]),
      ),
    ],
    // Trained equally, the more important muscle is further from its share.
    entries: [entry(5, today, 2)],
  };
  const { exercises, muscles } = recommendations(db, today);
  const ids = (records: { id: number }[]) => records.map((r) => r.id);
  expect(ids(exercises)).toEqual([3, 2, 1, 4, 5]);
  expect(ids(muscles)).toEqual([2, 1, 3]);
});

test("pills show the muscles worked at least 0.75, highlighting those 1.25 times the average", () => {
  const db = {
    // Trained equally, priorities follow importance. M2 is above the average of M1 to M5 but
    // doesn't stand out. M6 stands out most but never shows as a pill.
    muscles: [muscle(1, 2), muscle(2, 1.4), muscle(3), muscle(4), muscle(5), muscle(6, 4)],
    exercises: [
      exercise(1, [
        [1, 1],
        [2, 0.75],
        [6, 0.5],
      ]),
      ...[3, 4, 5].map((id) => exercise(id - 1, [[id, 1]])),
      exercise(
        5,
        [1, 2, 3, 4, 5, 6].map((id): [number, number] => [id, 0.5]),
      ),
    ],
    entries: [entry(5, today, 4)],
  };
  expect(exerciseOn(db, today, 1)?.pills).toEqual([
    { name: "M1", highlighted: true },
    { name: "M2", highlighted: false },
  ]);
  expect(exerciseOn(db, today, 2)?.pills).toEqual([{ name: "M3", highlighted: false }]);
  expect(muscleOn(db, today, 1)?.highlighted).toBe(true);
  expect(muscleOn(db, today, 6)?.highlighted).toBe(false);

  // Once M1 and M2 are trained a lot, M3 stands out instead.
  db.entries.push(entry(1, today, 12));
  expect(exerciseOn(db, today, 1)?.pills).toEqual([
    { name: "M1", highlighted: false },
    { name: "M2", highlighted: false },
  ]);
  expect(exerciseOn(db, today, 2)?.pills).toEqual([{ name: "M3", highlighted: true }]);
});

test("nothing is highlighted when every muscle needs work equally", () => {
  const db = {
    muscles: [muscle(1), muscle(2)],
    exercises: [exercise(1, [[1, 1]]), exercise(2, [[2, 1]])],
    entries: [],
  };
  expect(muscleOn(db, today, 1)?.highlighted).toBe(false);
  expect(muscleOn(db, today, 2)?.highlighted).toBe(false);
});
