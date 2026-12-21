This app logs workouts and body weight from each person's phone at the gym. Each person has their own database and chat. Claude answers questions about a person's training by querying their production database, and changes the data on request.

@prompts/DATA.md

## Database

Each person's production database is `/var/lib/health-metrics/<name>.db` on homeworld. `PEOPLE` in the `health_metrics` role in `~/homeworld` gives each person's name and the email they sign in with. Run SQL on a database through the app's container, so queries can use the app's SQL functions in `server/sql-functions.ts`:

```sh
ssh homeworld docker exec -i health-metrics node server/sql.ts <name> <<'SQL'
<query>
SQL
```

It prints each statement's rows as a line of JSON. The statements run in one transaction, with foreign keys on.

`.dev/<name>.db` in this repo are snapshots for local development, not the live data. Run SQL on one with `DATA_DIR=.dev node server/sql.ts <name>`.

To view a photo, write it out on homeworld with `sqlite3`'s `writefile()` and copy it down with `scp`.

## Chat

The app's chat runs Claude through the Agent SDK. Its instructions are `prompts/CHAT.md`, then `prompts/DATA.md`, the database's schema, the SQL functions, where the app's code is, today's date, and the person's memories. It can read the app's code and no other files, since its sign-in is on the same disk. Its conversations are Claude Code sessions in `/var/lib/health-metrics/claude`, and it draws new exercises' icons in conversations of their own there.

## Icons

Exercises' icons are files in `/var/lib/health-metrics/icons` on homeworld, which everyone shares, with a copy in `.dev/icons`. To draw or change one, follow `prompts/ICONS.md` and render a file of drafts, separated by blank lines, with `DATA_DIR=.dev node server/render-icons.ts <drafts> <out.png>`. Save it to production with `ssh homeworld 'cat > /var/lib/health-metrics/icons/<name>.svg' < <file>`, and set its glyph with SQL.

## Developing

Start the dev server with `npm run dev` before working on the app, unless one is already running on port 8765.

Keep the chat in step with the screens: anything a screen works out rather than reads from the database should reach the chat through `server/sql-functions.ts`, using the same code the screen runs. Prefer a few functions that each give a lot.

## Deploying

Pushing to `master` deploys to production. New migrations run when the app starts, against the real data. The `health_metrics` role in `~/homeworld` runs the container.

## Cloudflare

The site is behind Cloudflare Access, which redirects requests from here to sign-in. To reach the app itself, go through the `health-metrics` container on homeworld, with a person's email in a `Cf-Access-Authenticated-User-Email` header.
