import { expect, test } from "@playwright/test";
import { createWeighIn, loadData, openDb, runSql } from "../db.ts";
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
