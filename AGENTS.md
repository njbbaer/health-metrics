This app logs workouts and body weight from the user's phone at the gym. Claude answers questions about the user's training by querying the production database, and changes the data on request.

@DATA.md

## Database

The production database is `/var/lib/health-metrics/health.db` on homeworld. Run SQL on it over ssh:

```sh
ssh homeworld sqlite3 /var/lib/health-metrics/health.db <<'SQL'
<query>
SQL
```

`dev.db` in this repo is a snapshot for local development, not the live data.

To change data, start with `PRAGMA foreign_keys = ON`. The CLI leaves it off, so deletes wouldn't cascade or be checked.

To view a photo, write it out with `writefile()` and copy it down with `scp`.

## Chat

The app's chat runs Claude through the Agent SDK. Its instructions are `CHAT.md`, then `DATA.md` and the database's schema. Its conversations are Claude Code sessions in `/var/lib/health-metrics/claude`.

## Developing

Start the dev server with `npm run dev` before working on the app, unless one is already running on port 8765.

Draw each icon as a single path. A translucent color is painted once per shape, so separate shapes brighten where they cross.

## Deploying

Pushing to `master` deploys to production. New migrations run when the app starts, against the real data. The `health_metrics` role in `~/homeworld` runs the container.

## Cloudflare

The site is behind Cloudflare Access, which redirects requests from here to sign-in. To reach the app itself, go through the `health-metrics` container on homeworld.
