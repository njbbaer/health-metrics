// Scores exercises by how much a minute of each would help right now. A muscle's priority is its
// importance divided by its recent sets plus K, so each set it gets helps less than the one
// before. A set of an exercise is worth its muscles' priorities, each times how much the set
// counts for that muscle, and the exercise's score is that worth per minute. Days are YYYY-MM-DD,
// and `today` is the local date.

// A set counts for less as it ages, falling by a factor of e every 7 days, a half-life of about 5
// days. A muscle trained n sets a week then holds near n recent sets.
const FADE_DAYS = 7;
// Fits the diminishing returns to the square-root curve of muscle growth against weekly sets in
// Pelland et al. 2025, over 0 to 20 sets.
const K = 2;
// A muscle is highlighted when its priority is at least this many times the median of the muscles
// that show as pills.
const STANDOUT = 1.5;
// The least a muscle can be worked and still show as a pill.
const PILL_FRACTION = 0.75;

/**
 * What the add screen recommends on `today`. Exercises come best first, each with its score and
 * the pills for the muscles it works most, marking the highlighted ones. Those without a score,
 * because they work no muscles or were done today, come last. Muscles come by priority, each with
 * its recent sets and whether it's highlighted.
 */
export function recommendations(db, today) {
  const recent = recentSets(db, today);
  const priority = new Map(db.muscles.map((m) => [m.id, m.importance / (recent.get(m.id) + K)]));
  const names = new Map(db.muscles.map((m) => [m.id, m.name]));
  const doneToday = new Set(db.entries.filter((e) => e.day === today).map((e) => e.exerciseId));
  const isPill = (m) => m.fraction >= PILL_FRACTION;
  // Only muscles that show as a pill somewhere can be highlighted.
  const shown = [
    ...new Set(db.exercises.flatMap((e) => e.muscles.filter(isPill).map((m) => m.muscleId))),
  ];
  const cutoff = STANDOUT * median(shown.map((id) => priority.get(id)));
  const highlighted = new Set(shown.filter((id) => priority.get(id) >= cutoff));
  // How much a minute of the exercise would help.
  const score = (exercise) => {
    if (!exercise.muscles.length || doneToday.has(exercise.id)) return null;
    const set = exercise.muscles.reduce((sum, m) => sum + m.fraction * priority.get(m.muscleId), 0);
    return set / exercise.minutesPerSet;
  };
  const exercises = db.exercises.map((e) => ({
    id: e.id,
    name: e.name,
    score: score(e),
    pills: e.muscles
      .filter(isPill)
      .map((m) => ({ name: names.get(m.muscleId), highlighted: highlighted.has(m.muscleId) })),
  }));
  const muscles = db.muscles.map((m) => ({
    id: m.id,
    name: m.name,
    recentSets: recent.get(m.id),
    priority: priority.get(m.id),
    highlighted: highlighted.has(m.id),
  }));
  return {
    exercises: exercises.sort(
      (a, b) => Number(a.score === null) - Number(b.score === null) || b.score - a.score,
    ),
    muscles: muscles.sort((a, b) => b.priority - a.priority),
  };
}

// Each muscle's recent sets by its id: the sets up to `today` that worked it, each faded by its age
// and times how much it counts for the muscle.
function recentSets(db, today) {
  const exercises = new Map(db.exercises.map((e) => [e.id, e]));
  const recent = new Map(db.muscles.map((m) => [m.id, 0]));
  for (const entry of db.entries.filter((e) => e.day <= today)) {
    const age = (Date.parse(today) - Date.parse(entry.day)) / 86_400_000;
    const sets = entry.sets.length * Math.exp(-age / FADE_DAYS);
    for (const { muscleId, fraction } of exercises.get(entry.exerciseId).muscles) {
      recent.set(muscleId, recent.get(muscleId) + fraction * sets);
    }
  }
  return recent;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}
