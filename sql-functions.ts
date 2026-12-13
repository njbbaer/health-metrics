// Functions the app adds to its SQL, so queries can use the calculations behind its screens. Each
// gets the app's data, the same the screens get, then its arguments from the query, and gives back
// a number, text, NULL, or an object, which SQL gets as JSON. The chat's instructions list them
// with their descriptions.

import type { SQLOutputValue } from "node:sqlite";
import type { Data } from "./db.ts";
import { day as dayFormat } from "./schemas.ts";
import { MARGIN, trend } from "./static/trend.js";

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
];

function asDay(value: SQLOutputValue) {
  if (typeof value === "string" && dayFormat.safeParse(value).success) return value;
  throw new Error(`Expected a day like '2026-12-12', not ${value}`);
}
