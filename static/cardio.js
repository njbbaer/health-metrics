// A cardio session's totals, worked out from its intervals, since steps and distance aren't stored.

// The step rate at each level of the gym's Matrix ClimbMill, from Matrix's manual.
const STEPS_PER_MINUTE = [
  24, 30, 36, 42, 48, 54, 60, 66, 72, 78, 84, 90, 96, 102, 108, 114, 120, 126, 132, 138, 143, 148,
  153, 158, 162,
];

// How many seconds each interval ran: until the next one starts, or the last until the end.
export function intervalLengths(c) {
  return c.intervals.map(
    (interval, i) => (c.intervals[i + 1]?.start ?? c.duration) - interval.start,
  );
}

/** The session's total: `steps` on the stairstepper, or `miles` on the treadmill. */
export function cardioTotal(c) {
  const lengths = intervalLengths(c);
  const sum = (perSecond) =>
    c.intervals.reduce((total, x, i) => total + perSecond(x) * lengths[i], 0);
  return c.machine === "stairstepper"
    ? { steps: sum((x) => STEPS_PER_MINUTE[x.level - 1] / 60) }
    : { miles: sum((x) => x.speed / 3600) };
}
