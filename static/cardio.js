// A cardio session's totals, worked out from its intervals, since they aren't stored. Calories are
// excess ones, above resting, from oxygen use in ml per kg per minute.

// The step rate at each level of the gym's Matrix ClimbMill, from Matrix's manual.
const STEPS_PER_MINUTE = [
  24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138, 143, 148,
  153, 158, 162,
];
// The ClimbMill's riser in meters, 8 in on Matrix's Endurance and Performance models.
const RISER = 0.2032;
// Oxygen to climb one meter per kg, in ml, from Holland 1990's stepmill equation. Measured
// stepmill and escalator climbing land within 10% of it.
const LIFT = 2.0;
// Resting oxygen use, 1 MET.
const REST = 3.5;
// Calories per ml of oxygen, and the watts per kg that 1 ml per kg per minute supplies.
const CALORIES_PER_ML = 0.005;
const WATTS_PER_ML = (CALORIES_PER_ML * 4184) / 60;
const LB = 0.45359237;
const MPH = 0.44704;

// How many seconds each interval ran: until the next one starts, or the last until the end.
export function intervalLengths(c) {
  return c.intervals.map(
    (interval, i) => (c.intervals[i + 1]?.start ?? c.duration) - interval.start,
  );
}

/**
 * The session's totals: `steps` on the stairstepper or `miles` on the treadmill, and `calories`,
 * at the weight of the weigh-in nearest its day, or null without any.
 */
export function cardioTotals(c, weighIns) {
  const lengths = intervalLengths(c);
  const sum = (perSecond) =>
    c.intervals.reduce((total, x, i) => total + perSecond(x) * lengths[i], 0);
  const weight = nearestWeight(weighIns, c.day);
  const perKg = sum((x) => (excessOxygen(c.machine, x) * CALORIES_PER_ML) / 60);
  return {
    ...(c.machine === "stairstepper"
      ? { steps: sum((x) => STEPS_PER_MINUTE[x.level - 1] / 60) }
      : { miles: sum((x) => x.speed / 3600) }),
    calories: weight === null ? null : perKg * weight * LB,
  };
}

// Oxygen used above resting during an interval. Climbing costs the lift of each riser. On the
// treadmill, the body walks or runs, whichever costs less, as it tends to.
function excessOxygen(machine, x) {
  if (machine === "stairstepper") return LIFT * RISER * STEPS_PER_MINUTE[x.level - 1];
  const speed = x.speed * MPH;
  return Math.min(walking(speed, x.incline), running(speed, x.incline)) - REST;
}

// Walking, from Looney et al. 2019 (LCDA), at a speed in m/s and an incline in percent.
function walking(speed, incline) {
  const uphill = 1 - 1.05 ** (1 - 1.1 ** (incline + 32));
  const watts = 1.44 + 1.94 * speed ** 0.43 + 0.24 * speed ** 4 + 0.34 * speed * incline * uphill;
  return watts / WATTS_PER_ML;
}

// Running, from ACSM, at a speed in m/s and an incline in percent.
function running(speed, incline) {
  const perMinute = speed * 60;
  return REST + 0.2 * perMinute + (0.9 * perMinute * incline) / 100;
}

// The weight of the weigh-in nearest the day, or null without any.
function nearestWeight(weighIns, day) {
  const distance = (w) => Math.abs(Date.parse(w.day) - Date.parse(day));
  const nearest = weighIns.reduce(
    (best, w) => (!best || distance(w) < distance(best) ? w : best),
    null,
  );
  return nearest?.weight ?? null;
}
