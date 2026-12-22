// Scores exercises by how much a minute of each would help. A muscle's priority is 1 over K plus its
// recent sets per share, its importance over the average, so every muscle tends to its share at any
// volume. An exercise with practice has a need of its own that only its sets meet: its practice over
// K plus its recent sets. An exercise's score is that need plus its muscles' priorities, each times
// how much a set counts for it, per minute. Days are local dates.

// A set counts for less as it ages, falling by a factor of e every 7 days, a half-life of about 5
// days. A muscle trained n sets a week then holds near n recent sets.
const FADE_DAYS = 7;
// Recent sets every muscle, per share, and every exercise counts as having. Small next to what light
// training leaves, and large next to what's left after a long break, which then barely matters.
const K = 0.25;
// A muscle is highlighted, and practice is due, at this many times the average priority of the
// muscles shown as pills.
const STANDOUT = 1.25;
// The least a muscle can be worked and still show as a pill.
const PILL_FRACTION = 0.75;

/**
 * What the add screen recommends on `today`: exercises best first with their scores and pills, the
 * unscored last, and muscles by priority with their recent sets and whether they're highlighted.
 * Hidden exercises are left out, though their sets still count.
 */
export function recommendations(db, today) {
  const exerciseSets = recentSets(db, today);
  const recent = new Map(db.muscles.map((m) => [m.id, 0]));
  for (const e of db.exercises) {
    for (const { muscleId, fraction } of e.muscles) {
      recent.set(muscleId, recent.get(muscleId) + fraction * exerciseSets.get(e.id));
    }
  }
  const meanImportance = db.muscles.reduce((sum, m) => sum + m.importance, 0) / db.muscles.length;
  const priority = new Map(
    db.muscles.map((m) => [m.id, 1 / (recent.get(m.id) / (m.importance / meanImportance) + K)]),
  );
  const names = new Map(db.muscles.map((m) => [m.id, m.name]));
  const doneToday = new Set(db.entries.filter((e) => e.day === today).map((e) => e.exerciseId));
  const isPill = (m) => m.fraction >= PILL_FRACTION;
  const listed = db.exercises.filter((e) => !e.hidden);
  // Only muscles that show as a pill somewhere can be highlighted.
  const shown = [
    ...new Set(listed.flatMap((e) => e.muscles.filter(isPill).map((m) => m.muscleId))),
  ];
  const average = shown.reduce((sum, id) => sum + priority.get(id), 0) / shown.length;
  const standsOut = (need) => need >= STANDOUT * average;
  const highlighted = new Set(shown.filter((id) => standsOut(priority.get(id))));
  const practiceNeed = (e) => e.practice / (exerciseSets.get(e.id) + K);
  // How much a minute of the exercise would help.
  const score = (exercise) => {
    if (doneToday.has(exercise.id)) return null;
    if (!exercise.muscles.length && !exercise.practice) return null;
    const set = exercise.muscles.reduce(
      (sum, m) => sum + m.fraction * priority.get(m.muscleId),
      practiceNeed(exercise),
    );
    return set / exercise.minutesPerSet;
  };
  const exercises = listed.map((e) => ({
    id: e.id,
    name: e.name,
    score: score(e),
    practiceNeed: practiceNeed(e),
    practiceDue: standsOut(practiceNeed(e)),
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

// Each exercise's recent sets by its id: its sets up to `today`, each faded by its age.
function recentSets(db, today) {
  const recent = new Map(db.exercises.map((e) => [e.id, 0]));
  for (const { exerciseId, day, sets } of db.entries.filter((e) => e.day <= today)) {
    const age = (Date.parse(today) - Date.parse(day)) / 86_400_000;
    recent.set(exerciseId, recent.get(exerciseId) + sets.length * Math.exp(-age / FADE_DAYS));
  }
  return recent;
}
