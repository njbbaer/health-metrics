# Health Metrics: Design

A personal web app for logging workouts and body weight from my phone at the gym. Claude does the analysis by querying the database directly, so the app has no charts or stats.

## Screens

### Feed

The home screen is a list of days, newest first. Today is always at the top, even when nothing has been logged yet. Below it are all earlier days with anything logged.

- Each day lists its exercises, cardio, and weigh-in together, most recently logged first, one row each with the name above its values, each value in a small pill (e.g. **Lat Pulldown** / `150×10` `150×9` `150×8` `130×8`). Tapping a line opens it for editing.
- Cardio shows only its minutes and its steps or distance, e.g. `60:00` `5.7 mi`.
- Each row starts with its icon, as on the Add screen. Cardio and weigh-in rows use fixed line icons for the treadmill, stairstepper, and scale, in the same style as the placeholder dumbbell. Line icons are drawn at the secondary brightness.
- A row with a note shows it on one line under the pills, cut off if it's too long.
- **Day note:** tapping a day's heading opens a sheet for a note about the whole day ("sick", "deload week", "hotel gym"), mostly as context for Claude. A small pencil beside the heading marks where to tap until the day has a note, which then shows under the heading. Saving it empty removes it.
- Dates read like "Mon, Nov 23", with the year added outside the current year. The last two days are "Today" and "Yesterday".
- A round **+** button in the bottom-right corner opens the Add screen.

### Add

The list of everything you can log. Each choice opens a new form dated today.

- A search field sits at the top. It isn't focused on open, so the keyboard only appears if you tap it.
- Exercises, **Treadmill**, **Stairstepper**, and **Weigh-in** share one list, from most recently done to least, with never-done ones last.
- Every row has its icon and how long ago it was last done ("3d ago"). Rows already done today are marked.
- If nothing matches the search exactly, a **Create "…"** row appears. It asks for the exercise type (weight and reps is the default) and then opens the new exercise.

### Exercise

From top to bottom:

1. **Header:** the exercise's **icon**, its **name**, and the date below the name. Tapping anywhere on the icon or name opens the exercise dialog, and the header highlights while pressed. Tapping the date opens the date picker instead.
2. **Last time:** the date, sets, and note of the most recent earlier entry for this exercise, including one from earlier the same day. The sets show as pills, one size larger than the feed's, e.g. `150×10` `150×9` `150×8` `130×8`. Tapping the box opens that entry, on Cardio and Weigh-in too. For an exercise you've never done, the box shows "None".
3. **Sets:** one row per set, edited in place. Each row has the set number, −/+ buttons around each value, and a button to remove the set. The value names ("LB", "REPS") appear once as column headings. Tapping a number selects it and opens the number keypad, so typing replaces it. An empty added-weight field shows a faded 0.
4. **+ Add set**, a prominent button at the end of the list. The new set is scrolled into view.
5. **+ Note**, collapsed until tapped.
6. **Save**, a large button pinned to the bottom. It's disabled when there are no sets.

Step sizes are 5 lb for weight, 1 for reps, and 15 s for durations.

### Exercise dialog

A sheet from the bottom of the screen for the exercise itself, separate from the entry. Opening it doesn't focus a text field, so the keyboard stays down.

- **Name:** renaming to another exercise's name shows "An exercise with that name already exists."
- **Note:** details about the exercise, mostly as context for Claude ("rope attachment, high pulley").
- **Icon:** chosen from the phone's gallery, e.g. one made with an image generator. It's shrunk to 256 px on its longest side, since it's only shown small. Exercises without one show a placeholder.
- **Photo:** taken with the rear camera, for Claude to identify the machine. It's shrunk to 2212 px on its longest side, the most Claude sees of a 4:3 photo. It's only shown here.
- **Save** applies everything at once. **Cancel** or tapping outside discards the changes.

### Cardio

The title is the machine's name, and a session can't move to the other machine. A **Last time** box like the Exercise screen's shows the most recent earlier session on the same machine, or "None" for a first session on it. Below it are the session's total minutes and its intervals, both starting as last time's.

Each interval is a row with the minute it starts and the machine's settings from then on: the level, or speed and incline. The first interval starts at 0 and can't be removed. **+ Add interval** adds a row with the settings of the one above it and focuses its start, which is typed in and can be a decimal like 2.5. Step sizes are 1 minute, 1 level, 0.1 mph, and 0.5% incline.

### Weigh-in

One number, starting at your last weigh-in, plus an optional note. The same **Last time** box shows the previous weigh-in, or "None" before the first. The step size is 0.2 lb.

## Pre-fill

A new entry starts as a copy of the exercise's most recent earlier entry, with all its sets. For an exercise you've never done, it starts with one empty set. **+ Add set** adds a copy of the last set.

## Saving and editing

- An exercise is saved as a whole when you tap **Save**. Tapping an entry in the feed opens the same screen, and saving replaces its sets.
- **Save** is disabled while a save is in progress, so a double tap can't save twice.
- On a new form, **Save** is always shown, since an untouched copy of last time is a valid entry. On an existing entry, the bottom bar with **Save** only appears once something differs from what's saved, and disappears again if the change is undone.
- Forms use the browser's built-in validation. Required values (weight and reps, reps, or duration, depending on the exercise; every cardio field; the weigh-in) must be filled in, nothing except added weight can be negative, reps, seconds, and level must be whole numbers, and levels go from 1 to 25. Each interval must start after the one above it and before the session ends. If anything is invalid, Save doesn't go through: the browser focuses the first invalid field with its message, and every invalid field is outlined in red.
- After saving or deleting, the app goes back to the feed already in your history, leaving the form ahead of it, so the back gesture leaves the app instead of reopening the form. The in-app back arrow works like the back gesture.
- If a save or delete fails, a red banner stays on screen above where **Save** goes, and the form keeps what you entered.
- Unsaved edits stay with the form's place in history. Leaving a form, for example through its Last time box, and coming back with back, forward, or a reload restores them. Saving or deleting clears them, so going forward to a form you saved starts it fresh.
- Deleting an entry takes two taps (**Delete entry**, then **Tap again to delete**). Removing a set also takes two: the first turns its trash button red, and the second removes it. Only one can be pending at a time, and any other edit cancels it.
- Every Exercise, Cardio, and Weigh-in screen has the same header: its icon, its title, and the date below the title, "Today" for a new form. Cardio's icon and title are its machine's. Tapping the date opens the date picker, which can't clear the date. On a new form, changing the date re-fills it from the entry before the new date, unless you've already edited it. Changing the date on an existing entry moves it to that day.

## App structure

The app is a single page. The server answers every app URL with the same page, and screens switch in place without a page load.

- **URLs:** `/` (feed), `/new` (Add), `/entries/new?exercise=ID`, `/entries/ID`, `/cardio/new?machine=treadmill` or `stairstepper`, `/cardio/ID`, `/weigh-ins/new`, and `/weigh-ins/ID`.
- **Routing:** the Navigation API intercepts link taps, back, and forward. Reloads stay real page loads.
- **Screens:** the feed stays rendered behind the other screens, so returning to it is instant. Every other screen is rebuilt when its URL changes. Each screen's scroll position is saved per history entry and restored on back, forward, and reload.
- **Missing records:** a URL whose entry, session, weigh-in, or exercise doesn't exist, such as one deleted before going forward to it, shows the feed instead.
- **Data:** on open, the app loads all exercises, entries, cardio sessions, weigh-ins, and day notes in one request and keeps them in memory, so switching screens never waits on the network. Screens update when the data changes. If it can't load, the page says so and offers to try again.
- **Coming back to the app:** switching back to the app loads the data again in the background, so changes made outside the app and a new day show up without a reload. The new data is only swapped in on the feed, so it never changes under an open form or the Add screen; it waits until you're back on the feed.
- **Signing in again:** Cloudflare Access ends the session every 30 days. Opening the app after that goes through the sign-in page like any page load. In an app left open past then, a save fails with the usual banner, and reloading signs in again.
- **Saving:** saves and deletes go to the JSON API. A save responds with the saved record, which the app puts in its copy of the data before going back to the feed. A duplicate exercise name is rejected with a 409.
- **Images:** the dialog uploads an icon or photo to the API when you tap Save. The browser shrinks icons and photos and saves them as WebP before uploading, and Save waits until that's done. Uploads must be images of at most 20 MB.

The API, under `/api`:

| Method                  | Path                            | Does                                                              |
| ----------------------- | ------------------------------- | ----------------------------------------------------------------- |
| `GET`                   | `/api/data`                     | Everything the screens need, including each exercise's image URLs |
| `POST`                  | `/api/exercises`                | Creates an exercise                                               |
| `PUT`                   | `/api/exercises/ID`             | Updates its name and note                                         |
| `GET`, `PUT`, `DELETE`  | `/api/exercises/ID/images/KIND` | Serves, replaces, or removes its `photo` or `icon`                |
| `POST`, `PUT`, `DELETE` | `/api/entries[/ID]`             | Creates, replaces, or deletes an entry with its sets              |
| `POST`, `PUT`, `DELETE` | `/api/cardio[/ID]`              | Same for cardio sessions                                          |
| `POST`, `PUT`, `DELETE` | `/api/weigh-ins[/ID]`           | Same for weigh-ins                                                |
| `PUT`                   | `/api/days/DAY/note`            | Sets the day's note; an empty note removes it                     |

## Data model

All weights are in pounds. `created_at` is a UTC ISO 8601 timestamp. `day` is the local date in `America/Los_Angeles`, and it's what groups entries into a workout.

The schema is in `migrations/`. Every table is `STRICT`, so SQLite rejects values of the wrong type, and every `day` must be a real date in `YYYY-MM-DD` form. Empty notes are stored as NULL.

- An **exercise's kind** decides which values its sets record:
  - `weighted`: weight and reps.
  - `bodyweight`: reps, plus optional added weight.
  - `timed`: duration, plus optional added weight.
- **Added weight:** for bodyweight and timed exercises, `weight_lb` holds the added weight and is NULL when there is none, including when it's stepped down to 0. It goes below zero for an assisted machine, where −50 means 50 lb of assist, and pills show it as `−50×10`. Bodyweight plus `weight_lb` is the load moved. Dumbbell weights are for a single dumbbell. Machine weights are the number on the stack. Reps on one-sided exercises are per side.
- **Images:** each exercise has at most one photo and one icon. Both are WebP: the photo at most 2212 px on its longest side, and the icon 256 px. They live in their own table so queries over `exercises` never pull image data. The app serves an image with a long cache lifetime and its `created_at` in the URL, so it downloads once and a replacement shows right away.
- **Notes:** exercise notes describe the exercise itself, mostly for Claude. Entry notes describe one session, and day notes the whole day.
- **Entries:** an entry is one exercise done on one day. Picking the same exercise again later that day starts a second entry. Saving an entry replaces all of its sets.
- **Cardio:** a session records its duration and its intervals, each with a start in seconds and the machine's settings from then on. An interval runs until the next one starts, and the last until the session ends. The stairstepper records the level, and the treadmill speed and incline.
- **Steps and distance** aren't stored. The app works them out from the intervals: distance from speed, and steps from the level's step rate on the gym's Matrix ClimbMill, which is 24 steps per minute at level 1, 6 more per level up to 138 at level 20, then 143, 148, 153, 158, and 162 at level 25.

## Stack

- **Language and framework:** Node 24 with Hono, serving the JSON API and the app page. The server and tests are TypeScript, which Node runs directly. The frontend is plain JavaScript.
- **Validation:** Zod schemas in `schemas.ts` check every request body, including that each set has the values its exercise's kind records, before anything reaches the database.
- **Frontend:** Tailwind CSS with daisyUI, using daisyUI's `dark` theme. Alpine.js renders the screens, and a small router on the Navigation API switches between them. Alpine comes from npm. Everything is served under `/static/`, with no CDN and no JavaScript build step.
- **Caching:** the files the app page links to (the stylesheet, `app.js`, the icon, and the manifest) are served with a long cache lifetime and a content hash in their URL, which the server adds to the page. The modules `app.js` imports, Alpine included, can't carry a hash, so they're checked on every load, as is the app page itself, so a deploy shows up the next time the app opens. API responses are never cached.
- **CSS build:** Tailwind's CLI and daisyUI are npm dev dependencies. `npm run css` builds the stylesheet once, and `npm run dev` rebuilds it on change alongside the server. The Docker build runs the same command. Tailwind finds classes by scanning the app page and scripts, so class names are always written out in full.
- **Database:** SQLite through Node's built-in `node:sqlite` module, with no ORM. It uses WAL mode and foreign key checks. Schema changes are numbered `.sql` files, applied at startup and tracked with `PRAGMA user_version`. The server opens the file at `DB_PATH`, which the image sets to `/data/health.db`.
- **Keyboard:** the viewport sets `interactive-widget=resizes-content`, so the Android keyboard shrinks the page instead of covering it, keeping the field being typed into and the bottom bar visible.
- **Brightness:** text and icons use two levels: full brightness for main content, and 75% for everything secondary (dates, labels, notes, icons, set numbers, empty states, and quiet buttons like + Note and the trash buttons).
- **Layout:** each screen is a full-height column: the header, a scrolling middle, and the bottom bar. The page itself never scrolls, so Chrome's toolbars stay put and the bottom bar doesn't move. The page doesn't opt into edge-to-edge (`viewport-fit=cover`).
- **Home-screen install:** a web app manifest with `display: standalone`, linked with `crossorigin="use-credentials"`. Without that attribute, Cloudflare Access blocks the manifest and Android only adds a plain bookmark.
- **Dev:** `npm run dev` runs `dev.ts`, which serves the app from `dev.db`, a snapshot of production's database pulled over ssh on first run. A banner at the top says so, and its Reset button pulls a fresh snapshot. Production is opened read-only for the snapshot.
- **Tooling:** Biome formats and lints the code, and TypeScript's checker checks types. `npm run lint` runs both, and a git hook in `.githooks/` checks them before each commit.
- **Tests:** Playwright's test runner covers the screens: pre-fill, Last time, validation, saving, and navigation. Each browser test starts in a fresh browser context, and the tests run in parallel, each worker with its own copy of the server.

## Hosting and deployment

- **CI:** GitHub Actions runs lint and tests on every push to `master`, then publishes `ghcr.io/njbbaer/health-metrics:latest`.
- **homeworld role:** a new `health_metrics` role deploys the app through `compose_project`.
  - Joins a new `cloudflared_health_metrics_bridge` network and publishes no ports.
  - Runs as user `1000:1000` and stores its data in `/var/lib/health-metrics`.
  - Uses a Watchtower scope like simulacra's, so new images deploy on their own.
- **Cloudflare:** a tunnel route sends `health-metrics.njbbaer.com` to the container. The existing `*.njbbaer.com` Access app, with its 30-day session, covers it.
- **Backups:** borgmatic already backs up `/var/lib`, which includes the database.

## Analysis access

- Add `sqlite3` to homeworld's packages. Claude queries with `ssh homeworld "sqlite3 -readonly /var/lib/health-metrics/health.db '…'"`.
- Claude views a photo by writing it out with `sqlite3`'s `writefile()` and copying it down.
- The repo's `CLAUDE.md` documents the schema conventions above and how to run queries.
- Changes like merging exercises, fixing entries, and changing an exercise's type are done by Claude on request, not through the app.

## Out of scope for this version

Routines and templates, rest timers, plate math, supersets, effort ratings, charts, offline mode, screens for managing exercises, and multiple users.
