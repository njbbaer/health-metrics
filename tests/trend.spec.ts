import { expect, test } from "@playwright/test";
import { trend } from "../static/trend.js";

const day = (d: number) => new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10);

// Seeded uniform and normal draws, so tests repeat.
function random(seed: number) {
  let a = seed >>> 0;
  const uniform = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), a | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const normal = () => Math.sqrt(-2 * Math.log(1 - uniform())) * Math.cos(2 * Math.PI * uniform());
  return { uniform, normal };
}

// Weigh-ins on about half of the days from day 0 to `days`, and on the last, with 0.8 lb of scale
// noise around a true weight that starts at 200 and changes at `rate(d)` lb a week.
function weighIns(days: number, rate: (d: number) => number, seed = 1) {
  const r = random(seed);
  const readings = [];
  let weight = 200;
  for (let d = 0; d <= days; d++) {
    if (r.uniform() < 0.5 || d === days)
      readings.push({ day: day(d), weight: weight + 0.8 * r.normal() });
    weight += rate(d) / 7;
  }
  return readings;
}

// The trend, for histories long enough to have one.
function estimate(...args: Parameters<typeof trend>) {
  const result = trend(...args);
  if (!result) throw new Error("No trend");
  return result;
}

test("a steady loss is found through scale noise, and so is the noise's size", () => {
  const readings = weighIns(84, () => -0.5);
  const result = estimate(readings, [], day(84));
  expect(Math.abs(result.rate + 0.5)).toBeLessThan(2 * result.rateSd);
  expect(result.rateSd).toBeLessThan(0.25);
  expect(Math.abs(result.weight - (200 - 6))).toBeLessThan(2 * result.weightSd);
  expect(result.noise.scale).toBeCloseTo(0.8, 0);
});

test("there's no trend until weigh-ins on four days, and later ones are left out", () => {
  const readings = [
    { day: day(0), weight: 200 },
    { day: day(2), weight: 200.2 },
    { day: day(3), weight: 199.6 },
    { day: day(5), weight: 199.8 },
  ];
  expect(trend(readings.slice(0, 3), [], day(5))).toBeNull();
  expect(trend([...readings.slice(0, 3), { day: day(3), weight: 199.8 }], [], day(5))).toBeNull();
  expect(trend(readings, [], day(5))).not.toBeNull();
  expect(trend([...readings, { day: day(6), weight: 210 }], [], day(5))).toEqual(
    trend(readings, [], day(5)),
  );
});

test("a day's weigh-ins count as one, their average, so a duplicate changes nothing", () => {
  const readings = weighIns(28, () => -0.5);
  const [{ day: first }, second] = readings;
  const split = [
    { day: first, weight: 199.5 },
    { day: first, weight: 200.5 },
    ...readings.slice(1),
  ];
  const averaged = [{ day: first, weight: 200 }, ...readings.slice(1)];
  expect(estimate(split, [], day(28))).toEqual(estimate(averaged, [], day(28)));
  expect(estimate([second, ...readings], [], day(28))).toEqual(estimate(readings, [], day(28)));
});

test("identical weigh-ins still leave the rounding to 0.2 lb as noise", () => {
  const readings = [0, 1, 2, 3].map((d) => ({ day: day(d), weight: 200 }));
  const result = estimate(readings, [], day(3));
  expect(result.noise.scale).toBeCloseTo(0.2 / Math.sqrt(12));
  expect(result.rateSd).toBeGreaterThan(0);
});

test("ahead of the last weigh-in, the weight moves by the rate and grows less sure", () => {
  const readings = weighIns(28, () => -0.5);
  const then = estimate(readings, [], day(28));
  const later = estimate(readings, [], day(35));
  expect(later.weight).toBeCloseTo(then.weight + then.rate);
  expect(later.rate).toBeCloseTo(then.rate);
  expect(later.weightSd).toBeGreaterThan(then.weightSd);
  expect(later.rateSd).toBeGreaterThan(then.rateSd);
});

test("a new target widens the rate's uncertainty by the change, and the first changes nothing", () => {
  const readings = weighIns(28, () => 0);
  const before = estimate(readings, [], day(30));
  expect(estimate(readings, [{ day: day(0), rate: 0.25 }], day(30))).toEqual(before);
  const after = estimate(
    readings,
    [
      { day: day(0), rate: 0 },
      { day: day(30), rate: -0.5 },
    ],
    day(30),
  );
  expect(after.rate).toBeCloseTo(before.rate);
  expect(after.rateSd ** 2).toBeCloseTo(before.rateSd ** 2 + 0.5 ** 2);
});

test("after a new target, the rate catches up to the change sooner, over 10 histories", () => {
  const targets = [
    { day: day(0), rate: 0 },
    { day: day(56), rate: -1 },
  ];
  let withTarget = 0;
  let without = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const readings = weighIns(70, (d) => (d < 56 ? 0 : -1), seed);
    withTarget += Math.abs(estimate(readings, targets, day(70)).rate + 1);
    without += Math.abs(estimate(readings, [], day(70)).rate + 1);
  }
  expect(withTarget).toBeLessThan(without);
});

test("a target change counts from the first weigh-in on, before the rate is known", () => {
  const readings = weighIns(14, () => 0);
  const changeOn = (d: string) => [
    { day: day(-1), rate: 0 },
    { day: d, rate: -1 },
  ];
  const unchanged = estimate(readings, [], day(14));
  expect(estimate(readings, changeOn(readings[0].day), day(14))).toEqual(unchanged);
  expect(estimate(readings, changeOn(readings[1].day), day(14))).not.toEqual(unchanged);
});
