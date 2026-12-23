import { expect, test } from "@playwright/test";
import {
  createCardio,
  createEntry,
  createExercise,
  createWeighIn,
  loadData,
  openDb,
  runSql,
} from "../server/db.ts";
import { recommendations } from "../static/recommend.js";
import { MARGIN, trend } from "../static/trend.js";

// The single value a query of one row and column gives.
function value(db: ReturnType<typeof openDb>, sql: string) {
  const [rows] = runSql(db, sql) as Record<string, unknown>[][];
  return Object.values(rows[0])[0];
}

test("weight_trend gives the weigh-in screen's trend, with margins as its ± shows them", () => {
  const db = openDb(":memory:");
  const weighIns = [202, 201.4, 202.2, 201.6, 201].map((weight, i) => ({
    day: `2026-12-0${2 * i + 1}`,
    weight,
    notes: "",
  }));
  for (const weighIn of weighIns) createWeighIn(db, weighIn);
  db.exec(`INSERT INTO weight_targets (day, rate_lb_per_week)
    VALUES ('2026-12-01', 0), ('2026-12-06', -0.5)`);
  const data = loadData(db);
  const shown = trend(data.weighIns, data.weightTargets, "2026-12-10");
  expect(JSON.parse(value(db, "SELECT weight_trend('2026-12-10')") as string)).toEqual({
    weight: shown?.weight,
    weightMargin: MARGIN * (shown?.weightSd ?? 0),
    rate: shown?.rate,
    rateMargin: MARGIN * (shown?.rateSd ?? 0),
  });
});

test("weight_trend is NULL without enough weigh-ins, and says how to call it", () => {
  const db = openDb(":memory:");
  expect(value(db, "SELECT weight_trend('2026-12-10')")).toBeNull();
  expect(() => runSql(db, "SELECT weight_trend()")).toThrow("Call weight_trend(day)");
  expect(() => runSql(db, "SELECT weight_trend('Dec 10')")).toThrow(
    "Expected a day like '2026-12-12', not Dec 10",
  );
});

test("recommendations gives the add screen's, as of its day, and unpacks into rows", () => {
  const db = openDb(":memory:");
  const curl = createExercise(db, { name: "Dumbbell curl", kind: "weighted", notes: "" });
  const row = createExercise(db, { name: "Cable row", kind: "weighted", notes: "" });
  db.exec(`INSERT INTO muscles (name, importance) VALUES ('Biceps', 1), ('Back', 1.5);
    INSERT INTO exercise_muscles (exercise_id, muscle_id, fraction)
      VALUES (${curl.id}, 1, 1), (${row.id}, 2, 1), (${row.id}, 1, 0.5);`);
  const set = { weight: 30, reps: 10, duration: null };
  createEntry(db, { exerciseId: curl.id, day: "2026-12-05", notes: "", sets: [set, set, set] });
  createEntry(db, { exerciseId: row.id, day: "2026-12-10", notes: "", sets: [set] });
  const result = JSON.parse(value(db, "SELECT recommendations('2026-12-08')") as string);
  expect(result).toEqual(recommendations(loadData(db), "2026-12-08"));
  // The row on Dec 10 doesn't count yet.
  expect(result.muscles.find((m: { name: string }) => m.name === "Back").recentSets).toBe(0);

  const [names] = runSql(
    db,
    "SELECT e.value->>'name' AS name FROM json_each(recommendations('2026-12-08'), '$.exercises') AS e",
  );
  expect(names).toEqual([{ name: "Cable row" }, { name: "Dumbbell curl" }]);
});

test("cardio_totals gives every session's steps or miles and calories, from its intervals", () => {
  const db = openDb(":memory:");
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  // 10 minutes at level 8 and 15 at level 10, at 66 and 78 steps a minute.
  createCardio(db, {
    machine: "stairstepper",
    day: "2026-12-05",
    duration: 1500,
    intervals: [level(0, 8), level(600, 10)],
    notes: "",
  });
  createCardio(db, {
    machine: "treadmill",
    day: "2026-12-08",
    duration: 1800,
    intervals: [{ start: 0, level: null, speed: 6, incline: 1 }],
    notes: "",
  });
  createWeighIn(db, { day: "2026-12-06", weight: 200, notes: "" });
  const sessions = JSON.parse(value(db, "SELECT cardio_totals()") as string);
  expect(sessions).toEqual([
    {
      id: 1,
      day: "2026-12-05",
      machine: "stairstepper",
      duration: 1500,
      steps: expect.any(Number),
      calories: expect.any(Number),
    },
    {
      id: 2,
      day: "2026-12-08",
      machine: "treadmill",
      duration: 1800,
      miles: expect.any(Number),
      calories: expect.any(Number),
    },
  ]);
  expect(sessions[0].steps).toBeCloseTo(1830);
  expect(sessions[1].miles).toBeCloseTo(3);
});

test("plates gives the exercise screen's plates for a weight", () => {
  const db = openDb(":memory:");
  expect(JSON.parse(value(db, "SELECT plates(190, 2)") as string)).toEqual({
    plates: [45, 45, 5],
    weight: 190,
  });
  expect(() => runSql(db, "SELECT plates(190, 0)")).toThrow("1 or 2 sides");
});
