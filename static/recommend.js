// Scores exercises by how much a set of each would help for what it costs. A muscle's priority is 1
// over K plus its recent sets per share, its importance over the average, so every muscle tends to
// its share at any volume. An exercise with practice has a need of its own that only its sets meet:
// its practice over K plus its recent sets. An exercise's score is that need plus its muscles'
// priorities, each times how much a set counts for it, over the set's cost. Days are local dates.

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

// What a set costs in time and energy, where a hard set of leg curls is about 1. Every set costs
// SET_COST, and the rest add to it.
const SET_COST = 0.7;
// For each full set of a muscle of size 1.
const MUSCLE_COST = 0.4;
// For the strain of a heavy squat or deadlift.
const STRAIN_COST = 0.5;
// For doing a second side.
const SECOND_SIDE_COST = 0.5;
// For each lb of plates loaded.
const PLATE_LB_COST = 0.001;
// The plates an exercise is taken to use before it's first done.
const DEFAULT_PLATES_LB = 100;

/**
 * What the add screen recommends on `today`: exercises best first with their scores, costs, and
 * pills, the unscored last, and muscles by priority with their recent sets and whether they're
 * highlighted.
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
  const sizes = new Map(db.muscles.map((m) => [m.id, m.size]));
  const plates = latestPlates(db, today);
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
  // How much a set of the exercise would help for its cost.
  const score = (exercise) => {
    if (doneToday.has(exercise.id)) return null;
    if (!exercise.muscles.length && !exercise.practice) return null;
    const set = exercise.muscles.reduce(
      (sum, m) => sum + m.fraction * priority.get(m.muscleId),
      practiceNeed(exercise),
    );
    return set / setCost(exercise, sizes, plates.get(exercise.id));
  };
  const exercises = listed.map((e) => ({
    id: e.id,
    name: e.name,
    score: score(e),
    cost: setCost(e, sizes, plates.get(e.id)),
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

// What a set of the exercise costs, given the muscles' sizes by their ids and its plates in lb.
function setCost(exercise, sizes, plates) {
  const muscle = exercise.muscles.reduce((sum, m) => sum + m.fraction * sizes.get(m.muscleId), 0);
  return (
    SET_COST +
    MUSCLE_COST * muscle +
    STRAIN_COST * exercise.strain +
    (exercise.oneSided ? SECOND_SIDE_COST : 0) +
    PLATE_LB_COST * plates
  );
}

// The lb of plates each exercise takes by its id: its heaviest set the latest time it was done, up
// to `today`, or 0 if it doesn't use plates.
function latestPlates(db, today) {
  const plates = new Map(db.exercises.map((e) => [e.id, e.plateSides ? DEFAULT_PLATES_LB : 0]));
  const usesPlates = new Set(db.exercises.filter((e) => e.plateSides).map((e) => e.id));
  // The app adds new entries to the end, even for an earlier day.
  const entries = db.entries
    .filter((e) => e.day <= today && usesPlates.has(e.exerciseId))
    .sort((a, b) => a.day.localeCompare(b.day) || a.id - b.id);
  for (const { exerciseId, sets } of entries) {
    plates.set(exerciseId, Math.max(0, ...sets.map((s) => s.weight ?? 0)));
  }
  return plates;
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
