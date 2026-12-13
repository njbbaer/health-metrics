This app logs workouts and body weight from the user's phone at the gym. Claude answers questions about the user's training by querying the production database, and changes the data on request.

@prompts/DATA.md

## Database

The production database is `/var/lib/health-metrics/health.db` on homeworld. Run SQL on it through the app's container, so queries can use the app's SQL functions in `server/sql-functions.ts`:

```sh
ssh homeworld docker exec -i health-metrics node server/sql.ts <<'SQL'
<query>
SQL
```

It prints each statement's rows as a line of JSON. The statements run in one transaction, with foreign keys on.

`.dev/health.db` in this repo is a snapshot for local development, not the live data. Run SQL on it with `DB_PATH=.dev/health.db node server/sql.ts`.

To view a photo, write it out on homeworld with `sqlite3`'s `writefile()` and copy it down with `scp`.

## Chat

The app's chat runs Claude through the Agent SDK. Its instructions are `prompts/CHAT.md`, then `prompts/DATA.md`, the database's schema, the SQL functions, and where the app's code is. It can read the app's code and no other files, since its sign-in is on the same disk. Its conversations are Claude Code sessions in `/var/lib/health-metrics/claude`.

## Developing

Start the dev server with `npm run dev` before working on the app, unless one is already running on port 8765.

Keep the chat in step with the screens: anything a screen works out rather than reads from the database should reach the chat through `server/sql-functions.ts`, using the same code the screen runs. Prefer a few functions that each give a lot.

Draw each icon as a single path. A translucent color is painted once per shape, so separate shapes brighten where they cross.

## Deploying

Pushing to `master` deploys to production. New migrations run when the app starts, against the real data. The `health_metrics` role in `~/homeworld` runs the container.

## Cloudflare

The site is behind Cloudflare Access, which redirects requests from here to sign-in. To reach the app itself, go through the `health-metrics` container on homeworld.
