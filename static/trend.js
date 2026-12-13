// Estimates true weight and its rate of change from weigh-ins, with a Kalman filter. True weight
// changes at a rate that drifts at random, and each day's weigh-in is the true weight plus noise,
// such as water and food. How noisy weigh-ins are and how fast the rate drifts are fitted to the
// weigh-ins. A new target means the rate may have changed by as much as the target did, so the
// rate's variance grows by the square of the change.
//
// Times are in days and rates in lb a day, except that targets and results give rates a week.

// Even odds, before any weigh-ins, that the rate drifts by less than this in a week, in lb a week.
// It's a judgment of how much a rate wanders without a change of target, and weigh-ins outweigh it
// as they build up.
const TYPICAL_DRIFT = 0.1;
// Weigh-ins are read to the nearest 0.2 lb, so even a scale with no other noise is off by up to
// 0.1 lb either way, a variance of 0.2² / 12.
const ROUNDING = 0.2 ** 2 / 12;

// The ± shown around an estimate spans this many standard deviations, which hold the true value
// with 95% odds.
export const MARGIN = 1.96;

const DAY_MS = 86_400_000;
const toDays = (day) => Date.parse(day) / DAY_MS;
const mean = (xs) => xs.reduce((sum, x) => sum + x, 0) / xs.length;
// The standard deviation of the rate's change in a week, in lb a week, from q.
const weeklyDrift = (q) => Math.sqrt(q * 7) * 7;

/**
 * The trend as of `day`, from the weigh-ins and targets up to then: the true weight and its rate
 * of change, each with its standard deviation, and the noise levels fitted to the weigh-ins. Null
 * until there are weigh-ins on four days, two to start from and two to fit the noise with.
 */
export function trend(weighIns, targets, day) {
  const until = toDays(day);
  // A day's weigh-ins share its water and food, so they make one reading, their average.
  const days = Map.groupBy(
    weighIns.filter((w) => w.day <= day),
    (w) => w.day,
  );
  const readings = [...days]
    .map(([d, ws]) => ({ t: toDays(d), weight: mean(ws.map((w) => w.weight)) }))
    .sort((a, b) => a.t - b.t);
  if (readings.length < 4) return null;
  const changes = targetChanges(targets).filter((c) => c.t <= until);
  const noise = fitNoise(readings, changes);
  const { belief } = run(readings, changes, noise, until);
  return {
    weight: belief.w,
    weightSd: Math.sqrt(belief.ww),
    rate: belief.r * 7,
    rateSd: Math.sqrt(belief.rr) * 7,
    // The noise in a day's weigh-in in lb, and how much the rate drifts in a week, in lb a week.
    noise: { scale: Math.sqrt(noise.R), drift: weeklyDrift(noise.q) },
  };
}

// When the target changed, and the variance of how much the rate may have changed with it.
function targetChanges(targets) {
  const sorted = [...targets].sort((a, b) => a.day.localeCompare(b.day));
  return sorted.slice(1).map((target, i) => ({
    t: toDays(target.day),
    variance: ((target.rate - sorted[i].rate) / 7) ** 2,
  }));
}

// The likeliest noise levels given the readings: R, the variance of a reading about the true
// weight, and q, how fast the rate's variance grows a day. They're searched for by their logs,
// which are unbounded and free of units, with R's above the rounding. A short history can't tell
// drift from noise, so before the readings, the weekly drift is taken to be half-Cauchy with
// TYPICAL_DRIFT as its median, and each order of size of R as equally likely.
function fitNoise(readings, changes) {
  const toNoise = ([logR, logQ]) => ({ R: ROUNDING + Math.exp(logR), q: Math.exp(logQ) });
  // The half-Cauchy density of the drift, times how fast the drift grows with log q, which is in
  // proportion to the drift.
  const logPrior = (q) => {
    const drift = weeklyDrift(q);
    return Math.log(drift) - Math.log1p((drift / TYPICAL_DRIFT) ** 2);
  };
  const logProbability = (x) => {
    const noise = toNoise(x);
    return run(readings, changes, noise).logLikelihood + logPrior(noise.q);
  };
  // The search starts with the readings' variance as noise, or 1 lb² if they're all the same, and a
  // drift that alone would move weight by about as much over the time they span.
  const weights = readings.map((r) => r.weight);
  const variance = mean(weights.map((w) => (w - mean(weights)) ** 2)) || 1;
  const span = readings.at(-1).t - readings[0].t;
  const start = [Math.log(variance), Math.log(variance / span ** 3)];
  return toNoise(minimize((x) => -logProbability(x), start));
}

// Runs the filter over the readings and on to `until`, applying each target change at the start
// of its day. Returns the belief it ends with and how likely the readings were under it. The first
// two readings give the weight and rate to start from, so they don't count toward the likelihood.
function run(readings, changes, { R, q }, until = readings.at(-1).t) {
  const [first, second, ...rest] = readings;
  let next = 0;
  // The target changes after `from` and up to `to`, passing over any up to `from`.
  const changesBetween = (from, to) => {
    const between = [];
    for (; next < changes.length && changes[next].t <= to; next++) {
      if (changes[next].t > from) between.push(changes[next]);
    }
    return between;
  };
  const belief = start(first, second, changesBetween(first.t, second.t), R, q);
  // Brings the belief forward to time t, through the target changes on the way.
  const advance = (t) => {
    for (const change of changesBetween(belief.t, t)) {
      predict(belief, change.t, q);
      belief.rr += change.variance;
    }
    predict(belief, t, q);
  };
  let logLikelihood = 0;
  for (const { t, weight } of rest) {
    advance(t);
    logLikelihood += observe(belief, weight, R);
  }
  advance(until);
  return { belief, logLikelihood };
}

// The belief at the second reading. Nothing was known of the rate before, so the weight is the
// reading, and the rate is the slope from the first. The slope is off by the noise in both
// readings and by how far drift could bend the path between them. It's the rate averaged over the
// time between, so a target change in between also leaves it off by the change's share of the time
// before the change.
function start(first, second, changes, R, q) {
  const dt = second.t - first.t;
  const changed = changes.reduce((sum, c) => sum + c.variance * ((c.t - first.t) / dt) ** 2, 0);
  return {
    t: second.t,
    w: second.weight,
    r: (second.weight - first.weight) / dt,
    ww: R,
    wr: R / dt,
    rr: (2 * R + (q * dt ** 3) / 3) / dt ** 2 + changed,
  };
}

// Moves the belief forward to time t. The weight moves by the rate, and the rate drifts as a
// random walk, so the weight's variance grows by the drift's integral too.
function predict(b, t, q) {
  const dt = t - b.t;
  b.t = t;
  b.w += b.r * dt;
  b.ww += 2 * b.wr * dt + b.rr * dt ** 2 + (q * dt ** 3) / 3;
  b.wr += b.rr * dt + (q * dt ** 2) / 2;
  b.rr += q * dt;
}

// Corrects the belief by a reading with noise variance R, and returns the reading's log-likelihood.
// The surprise is split between weight and rate by how much each varies with the weight.
function observe(b, weight, R) {
  const surprise = weight - b.w;
  const variance = b.ww + R;
  const gain = b.ww / variance;
  const rateGain = b.wr / variance;
  b.w += gain * surprise;
  b.r += rateGain * surprise;
  b.rr -= rateGain * b.wr;
  b.wr -= gain * b.wr;
  b.ww -= gain * b.ww;
  return -0.5 * (Math.log(2 * Math.PI * variance) + surprise ** 2 / variance);
}

// A local minimum of f near `start`, by the Nelder–Mead method: a triangle of points that rolls
// downhill, stretching where the way is clear and shrinking around the bottom.
function minimize(f, start) {
  const at = (x) => ({ x, y: f(x) });
  const along = (from, to, s) => from.map((v, i) => v + s * (to[i] - v));
  let points = [start, [start[0] + 1, start[1]], [start[0], start[1] + 1]].map(at);
  for (let i = 0; i < 1000; i++) {
    points.sort((a, b) => a.y - b.y);
    const [best, middle, worst] = points;
    if (worst.y - best.y < 1e-10) break;
    const center = along(best.x, middle.x, 0.5);
    const reflected = at(along(worst.x, center, 2));
    if (reflected.y < best.y) {
      const expanded = at(along(worst.x, center, 3));
      points[2] = expanded.y < reflected.y ? expanded : reflected;
    } else if (reflected.y < middle.y) {
      points[2] = reflected;
    } else {
      const contracted = at(along(worst.x, center, reflected.y < worst.y ? 1.5 : 0.5));
      if (contracted.y < Math.min(worst.y, reflected.y)) points[2] = contracted;
      else points = [best, at(along(best.x, middle.x, 0.5)), at(along(best.x, worst.x, 0.5))];
    }
  }
  return points.sort((a, b) => a.y - b.y)[0].x;
}
