import { expect, test } from "@playwright/test";
import { cardioTotals } from "../static/cardio.js";

const weighIn = (day: string, weight: number) => ({ day, weight });
const treadmill = (intervals: [number, number, number][], duration: number) => ({
  machine: "treadmill",
  day: "2026-12-12",
  duration,
  intervals: intervals.map(([start, speed, incline]) => ({ start, speed, incline, level: null })),
});

test("running costs about a calorie per kg per km, and walking much less", () => {
  // 54 minutes running at 6 mph and 6 walking at 3, at 92.35 kg. Running is 0.2 ml/kg per m of
  // oxygen, and walking at 3 mph is 4.42 W/kg in all, less 3.5 ml/kg/min of rest.
  const session = treadmill(
    [
      [0, 6, 0],
      [3240, 3, 0],
    ],
    3600,
  );
  const { calories } = cardioTotals(session, [weighIn("2026-12-12", 203.6)]);
  const running = 0.2 * 160.93 * 92.35 * 54 * 0.005;
  const walking = (4.417 / ((0.005 * 4184) / 60) - 3.5) * 92.35 * 6 * 0.005;
  expect(calories).toBeCloseTo(running + walking, 0);
});

test("calories rise smoothly with treadmill speed, through the switch from walking to running", () => {
  const perMinute = (speed: number, incline: number) =>
    cardioTotals(treadmill([[0, speed, incline]], 60), [weighIn("2026-12-12", 200)]).calories ?? 0;
  for (const incline of [0, 5]) {
    for (let speed = 2; speed < 8; speed += 0.1) {
      const step = perMinute(speed + 0.1, incline) - perMinute(speed, incline);
      // Fast walking rises steeply, but a jump to the running equation would nearly double it.
      expect(step).toBeGreaterThan(0);
      expect(step).toBeLessThan(0.1 * perMinute(speed, incline));
    }
  }
});

test("climbing costs the lift of each step, at the weight of the nearest weigh-in", () => {
  // 10 minutes at level 8, 66 steps a minute, 0.2032 m each, at 2.0 ml of oxygen per kg per m.
  const session = {
    machine: "stairstepper",
    day: "2026-12-12",
    duration: 600,
    intervals: [{ start: 0, level: 8, speed: null, incline: null }],
  };
  const weighIns = [
    weighIn("2026-12-01", 210),
    weighIn("2026-12-10", 200),
    weighIn("2026-12-20", 190),
  ];
  const expected = 2.0 * 66 * 0.2032 * 200 * 0.45359237 * 10 * 0.005;
  expect(cardioTotals(session, weighIns).calories).toBeCloseTo(expected);
  expect(cardioTotals(session, []).calories).toBeNull();
});
