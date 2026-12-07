This app logs workouts and body weight from the user's phone at the gym. Claude answers questions about the user's training by querying the production database, and changes the data on request.

## Database

The production database is `/var/lib/health-metrics/health.db` on homeworld. Run SQL on it over ssh:

```sh
ssh homeworld sqlite3 /var/lib/health-metrics/health.db <<'SQL'
<query>
SQL
```

`dev.db` in this repo is a snapshot for local development, not the live data.

`day` is the local date in `America/Los_Angeles`.

## Sets

- Weight is what was added: the pin number on stacks and cables, all plates on both sides for bars and plate-loaded machines, and one dumbbell's or kettlebell's weight even when holding two. It leaves out the bar and other built-in weight, which the exercise's notes give when known.
- For `bodyweight` and `timed` exercises, `weight_lb` is NULL when nothing was added and negative for assist, where −50 means 50 lb of assist.
- Reps and durations are per side for exercises done one side at a time.

## Cardio

Steps and distance aren't stored. `static/data.js` works them out from the intervals: distance from the treadmill's speed, and steps from the stairstepper's step rate at each level.

## Photos

A photo in `exercise_images` shows an exercise's machine, for identifying it. To view one, write it out with `writefile()` and copy it down with `scp`.

## Tips

A tip in `tips` shows on its exercise's screen when logging a new entry, until it's dismissed.

## Muscles

The add screen recommends exercises that balance training across the muscles in `muscles`. A muscle's importance sets its share of training relative to the others. `exercise_muscles` gives how much one set of an exercise counts as a set for each muscle it works, and an exercise's `minutes_per_set` is about how long a set takes, including rest.

Give each new exercise its muscles and minutes per set in the production database, as for any other data change:

- 1 is a full set, as much as a set of an exercise aimed at that muscle. A muscle that assists gets about 0.5, as in fractional set counting. Muscles holding a heavy load, like grip on a deadlift, get some credit. Leave out muscles that only steady the body.
- Judge from the exercise's machine and setup, and from growth studies over muscle-activity ones where they exist. Check the values against published research and against a draft from Gemini that hasn't seen yours.
- Add a muscle only when being low on it would call for a different exercise. Keep its name short enough for a pill.
- Minutes per set are 4 for heavy barbell and dumbbell compounds, 3 for machine compounds and carries, and 2, the default, for isolation exercises.

## Changing Data

Start with `PRAGMA foreign_keys = ON`. The CLI leaves it off, so deletes wouldn't cascade or be checked. Keep each set's columns matching its exercise's kind, as `schemas.ts` defines.

## Exercise Names

- Names are "Equipment movement" in sentence case and singular, e.g. "Dumbbell hammer curl". Equipment is a word like barbell, dumbbell, trap bar, cable, or machine. The movement is its common name.
- Brand, model, attachment, grip, seat setting, and bar weight go in the exercise's notes, in that order, as one comma-separated line with no period, e.g. "Matrix, feet 3, hips 1, back 5". The brand goes in the name when it's needed to tell apart two machines for the same movement.
- "Farmer carry" has no equipment word. It covers carries with kettlebells, plates, or dumbbells.

## Developing

Start the dev server with `npm run dev` before working on the app, unless one is already running on port 8765.

## Deploying

Pushing to `master` deploys to production. New migrations run when the app starts, against the real data. The `health_metrics` role in `~/homeworld` runs the container.

## Cloudflare

The site is behind Cloudflare Access, which redirects requests from here to sign-in. To reach the app itself, go through the `health-metrics` container on homeworld.
