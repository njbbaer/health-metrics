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

## Changing Data

Start with `PRAGMA foreign_keys = ON`. The CLI leaves it off, so deletes wouldn't cascade or be checked. Keep each set's columns matching its exercise's kind, as `schemas.ts` defines.

## Exercise Names

- Names are "Equipment movement" in sentence case and singular, e.g. "Dumbbell hammer curl". Equipment is a word like barbell, dumbbell, trap bar, cable, or machine. The movement is its common name.
- Brand, model, attachment, grip, seat setting, and bar weight go in the exercise's notes, in that order, as one comma-separated line with no period, e.g. "Matrix, feet 3, hips 1, back 5". The brand goes in the name when it's needed to tell apart two machines for the same movement.

## Developing

Start the dev server with `npm run dev` before working on the app, unless one is already running on port 8765.

## Deploying

Pushing to `master` deploys to production. New migrations run when the app starts, against the real data. The `health_metrics` role in `~/homeworld` runs the container.

## Cloudflare

The site is behind Cloudflare Access, which redirects requests from here to sign-in. To reach the app itself, go through the `health-metrics` container on homeworld.
