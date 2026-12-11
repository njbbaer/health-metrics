import { expect, test } from "@playwright/test";
import type { MuscleWorked } from "../schemas.ts";
import { priorities, recommender } from "../static/recommend.js";

const today = "2026-12-07";

const muscle = (id: number, importance = 1) => ({ id, name: `M${id}`, importance });
// Muscles are given as [muscle id, fraction] pairs.
const exercise = (id: number, worked: [number, number][], minutesPerSet = 1) => ({
  id,
  minutesPerSet,
  muscles: worked.map(([muscleId, fraction]): MuscleWorked => ({ muscleId, fraction })),
});
const entry = (exerciseId: number, day: string, sets: number) => ({
  exerciseId,
  day,
  sets: Array(sets).fill({ weight: 100, reps: 10, duration: null }),
});

test("a muscle's priority is its importance over its recent sets plus 2", () => {
  const db = {
    muscles: [muscle(1, 1.5), muscle(2)],
    exercises: [exercise(1, [[1, 1]]), exercise(2, [[2, 0.5]])],
    // A set fades by a factor of e each week.
    entries: [entry(1, today, 4), entry(1, "2026-11-30", 2), entry(2, today, 4)],
  };
  const priority = priorities(db, today);
  expect(priority.get(1)).toBeCloseTo(1.5 / (4 + 2 * Math.exp(-1) + 2));
  expect(priority.get(2)).toBeCloseTo(1 / (0.5 * 4 + 2));
});

test("an exercise scores by the priorities of the muscles it works, per minute", () => {
  const db = {
    muscles: [muscle(1, 1.5), muscle(2, 0.5)],
    exercises: [exercise(1, [[1, 1]]), exercise(2, [[2, 1]], 2), exercise(3, [[1, 0.5]])],
    entries: [] as ReturnType<typeof entry>[],
  };
  const [first, second, third] = db.exercises;
  // After a break, the more important muscle comes first. A set of the second takes 2 minutes.
  let recommend = recommender(db, today);
  expect(recommend.score(first)).toBeCloseTo(1.5 / 2);
  expect(recommend.score(second)).toBeCloseTo(0.5 / 2 / 2);

  // Training a muscle lowers every exercise that works it, by how much each works it. An exercise
  // done today isn't scored again until tomorrow.
  db.entries.push(entry(1, today, 4));
  recommend = recommender(db, today);
  expect(recommend.score(first)).toBeNull();
  expect(recommend.score(third)).toBeCloseTo(0.5 * (1.5 / (4 + 2)));
  expect(recommender(db, "2026-12-08").score(first)).toBeCloseTo(1.5 / (4 * Math.exp(-1 / 7) + 2));
  expect(recommend.score(exercise(4, []))).toBeNull();
});

test("pills show the muscles worked at least 0.75, highlighting those 1.5 times the median", () => {
  const db = {
    // With nothing trained, priorities follow importance, and the median is M3's to M5's. M2 is
    // above it but doesn't stand out. M6 stands out most but never shows as a pill.
    muscles: [muscle(1, 2), muscle(2, 1.4), muscle(3), muscle(4), muscle(5), muscle(6, 4)],
    exercises: [
      exercise(1, [
        [1, 1],
        [2, 0.75],
        [6, 0.5],
      ]),
      ...[3, 4, 5].map((id) => exercise(id - 1, [[id, 1]])),
    ],
    entries: [] as ReturnType<typeof entry>[],
  };
  const [first, second] = db.exercises;
  let recommend = recommender(db, today);
  expect(recommend.pills(first)).toEqual([
    { name: "M1", highlighted: true },
    { name: "M2", highlighted: false },
  ]);
  expect(recommend.pills(second)).toEqual([{ name: "M3", highlighted: false }]);

  // Once M1 is trained, nothing stands out.
  db.entries.push(entry(1, today, 4));
  recommend = recommender(db, today);
  expect(recommend.pills(first)).toEqual([
    { name: "M1", highlighted: false },
    { name: "M2", highlighted: false },
  ]);
});
