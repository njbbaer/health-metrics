// Functions the app adds to SQL for the calculations behind its screens. Each gets the app's data,
// as the screens do, then the query's arguments, and returns a value or an object, given as JSON.

import type { SQLOutputValue } from "node:sqlite";
import { cardioTotals } from "../static/cardio.js";
import { platesFor } from "../static/plates.js";
import { recommendations } from "../static/recommend.js";
import { MARGIN, trend } from "../static/trend.js";
import type { Data } from "./db.ts";
import { day as dayFormat } from "./schemas.ts";

export type SqlFunction = {
  name: string;
  args: string[];
  description: string;
  call: (data: Data, ...args: SQLOutputValue[]) => object | number | string | null;
};

export const SQL_FUNCTIONS: SqlFunction[] = [
  {
    name: "weight_trend",
    args: ["day"],
    description:
      "The weight trend as of `day`, from the weigh-ins and targets up to then, as the weigh-in screen shows it: `weight`, the true weight in lb, and `rate`, its change in lb a week, each with a margin, `weightMargin` and `rateMargin`, that holds the true value with 95% odds. Give a margin as ±. NULL until there are weigh-ins on four days.",
    call(data, day) {
      const t = trend(data.weighIns, data.weightTargets, asDay(day));
      return (
        t && {
          weight: t.weight,
          weightMargin: MARGIN * t.weightSd,
          rate: t.rate,
          rateMargin: MARGIN * t.rateSd,
        }
      );
    },
  },
  {
    name: "recommendations",
    args: ["day"],
    description:
      "What the add screen recommends on `day`, as `exercises` and `muscles` lists. Exercises come best first, each with `id`, `name`, `score`, how much a set of it would help for its cost, given how much its muscles and practice need work, `cost`, what a set takes in time and energy, where a hard set of leg curls is about 1, `practiceNeed`, the points a set gets for practice, which are divided by its cost like its muscles' points, `practiceDue`, whether the screen shows a circular arrow by when it was last done, and `pills`, the muscles the screen shows for it, each with `name` and `highlighted`. An exercise that has no muscles or practice or was done that day has a NULL `score` and comes last, and a hidden one is left out. Muscles come by `priority`, how much each needs work, each with `id`, `name`, `recentSets`, its sets lately, faded by age so that n sets a week holds near n, and `highlighted`, whether the screen marks it as needing work at least 25% more than the average muscle shown in pills, which only those can be. Practice is due when `practiceNeed` is that high. Get rows with json_each, like `SELECT e.value->>'name' FROM json_each(recommendations(day), '$.exercises') AS e`.",
    call(data, day) {
      return recommendations(data, asDay(day));
    },
  },
  {
    name: "cardio_totals",
    args: [],
    description:
      "Every cardio session with the totals the app works out from its intervals, which aren't stored: `id`, `day`, `machine`, `duration` in seconds, `steps` on the stairstepper or `miles` on the treadmill, and `calories`, excess ones above resting, at the weight of the nearest weigh-in. Get rows with json_each, like `SELECT s.value->>'steps' FROM json_each(cardio_totals()) AS s WHERE s.value->>'day' >= '2026-12-07'`.",
    call(data) {
      return data.cardio.map((c) => ({
        id: c.id,
        day: c.day,
        machine: c.machine,
        duration: c.duration,
        ...cardioTotals(c, data.weighIns),
      }));
    },
  },
  {
    name: "plates",
    args: ["weight", "sides"],
    description:
      "The plates to load for `weight` lb split over `sides`, an exercise's `plate_sides` of 1 or 2, as its screen shows them for the latest set: `plates`, the fewest on each side from 45, 25, 10, 5, and 2.5 lb, and `weight`, what they make on all sides, which is less than asked when plates can't make it exactly or it takes more than 20 a side.",
    call(_data, weight, sides) {
      if (typeof weight !== "number" || (sides !== 1 && sides !== 2)) {
        throw new Error("Expected a weight in lb and 1 or 2 sides");
      }
      return platesFor(weight, sides);
    },
  },
];

function asDay(value: SQLOutputValue) {
  if (typeof value === "string" && dayFormat.safeParse(value).success) return value;
  throw new Error(`Expected a day like '2026-12-12', not ${value}`);
}
