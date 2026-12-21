// Runs the app on copies of production's databases and icons in .dev, with a banner saying so and
// for switching between people.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import type { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { type Context, Hono } from "hono";
import { getCookie } from "hono/cookie";
import { claudeAgent } from "./agent.ts";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { dbPath, displayName } from "./people.ts";

const DIR = ".dev";
// The people's names in production's order, so the first is who the app is for until switched.
const PEOPLE = `${DIR}/people.json`;
const COOKIE = "dev-person";
const port = Number(process.env.PORT ?? 8765);

function ssh(command: string, input?: string) {
  return execFileSync("ssh", ["homeworld", command], { input, maxBuffer: 1024 ** 3 });
}

// Runs in the production container and writes a consistent copy of a person's database to stdout.
// Opening it read-only means the copy can't change production.
const SNAPSHOT = (name: string) => `
import { readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const path = "/tmp/snapshot-" + process.pid + ".db";
const db = new DatabaseSync(process.env.DATA_DIR + "/" + ${JSON.stringify(`${name}.db`)}, { readOnly: true });
db.exec("VACUUM INTO '" + path + "'");
db.close();
process.stdout.write(readFileSync(path));
rmSync(path);
`;

// Runs in the production container and writes the icons folder's files to stdout as JSON, by name.
const ICONS = `
import { existsSync, readdirSync, readFileSync } from "node:fs";
const dir = process.env.DATA_DIR + "/icons";
const files = existsSync(dir) ? readdirSync(dir) : [];
process.stdout.write(JSON.stringify(Object.fromEntries(files.map((file) => [file, readFileSync(dir + "/" + file, "utf8")]))));
`;

// A copy of each person's database in production, by name, and of the icons' files.
function snapshot() {
  const people = JSON.parse(ssh("docker exec health-metrics printenv PEOPLE").toString());
  const node = "docker exec -i health-metrics node --input-type=module";
  return {
    databases: new Map(Object.keys(people).map((name) => [name, ssh(node, SNAPSHOT(name))])),
    icons: JSON.parse(ssh(node, ICONS).toString()) as Record<string, string>,
  };
}

// Replaces the copies, whose databases must be closed. New files mean their creation time is when
// they were copied.
function install({ databases, icons }: ReturnType<typeof snapshot>) {
  rmSync(DIR, { recursive: true, force: true });
  mkdirSync(`${DIR}/icons`, { recursive: true });
  for (const [name, copy] of databases) writeFileSync(dbPath(name, DIR), copy);
  for (const [file, markup] of Object.entries(icons)) writeFileSync(`${DIR}/icons/${file}`, markup);
  writeFileSync(PEOPLE, JSON.stringify([...databases.keys()]));
}

function open() {
  const names: string[] = JSON.parse(readFileSync(PEOPLE, "utf8"));
  return new Map(
    names.map((name) => {
      const db = openDb(dbPath(name, DIR));
      return [name, { db, app: createApp(db, claudeAgent(db, name)) }];
    }),
  );
}

if (!existsSync(PEOPLE)) install(snapshot());
type Person = { db: DatabaseSync; app: Hono };
let people: Map<string, Person> = open();

// The person picked in the banner, or else the first.
function person(c: Context) {
  const name = getCookie(c, COOKIE);
  return name && people.has(name) ? name : ([...people.keys()][0] as string);
}

// How long ago, e.g. "5 minutes ago", in the largest whole unit up to days.
function ago(date: Date) {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  const format = new Intl.RelativeTimeFormat("en");
  if (minutes < 1) return "just now";
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 24 * 60) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / (24 * 60)), "day");
}

function banner(current: string) {
  const copied = ago(statSync(dbPath(current, DIR)).birthtime);
  const switches = [...people.keys()]
    .filter((name) => name !== current)
    .map((name) => {
      const pick = `document.cookie = "${COOKIE}=${name}; path=/; max-age=31536000"; location.reload()`;
      return `<button class="btn btn-sm btn-neutral" onclick='${pick}'>Switch to ${displayName(name)}</button>`;
    })
    .join("");
  const reset = `this.disabled = true;
    fetch("/dev/reset", { method: "POST" })
      .then((r) => (r.ok ? location.reload() : Promise.reject()))
      .catch(() => { this.textContent = "Reset failed"; })`;
  return `
    <div style="display: flex; align-items: center; gap: 0.75rem; padding: 0.375rem 1rem; background: var(--color-warning); color: var(--color-warning-content); font-size: 0.875rem">
      <span style="flex: 1"><b>Dev</b> · ${displayName(current)} · Copied from production ${copied}</span>
      ${switches}
      <button class="btn btn-sm btn-neutral" onclick='${reset}'>Reset</button>
    </div>
    <style>
      body { display: flex; flex-direction: column; }
      body > [x-data="app()"] { flex: 1; min-height: 0; }
    </style>`;
}

const dev = new Hono();

// The fresh copies are fetched before the current ones are closed, so a failed copy changes
// nothing.
dev.post("/dev/reset", (c) => {
  const copies = snapshot();
  for (const { db } of people.values()) db.close();
  install(copies);
  people = open();
  return c.body(null, 204);
});

dev.all("*", async (c) => {
  const current = person(c);
  const res = await (people.get(current) as Person).app.fetch(c.req.raw);
  if (!res.headers.get("Content-Type")?.startsWith("text/html")) return res;
  const html = (await res.text()).replace(/<body[^>]*>/, (body) => body + banner(current));
  const headers = new Headers(res.headers);
  headers.delete("Content-Length");
  return new Response(html, { status: res.status, headers });
});

serve({ fetch: dev.fetch, port }, (info) => {
  console.log(`Dev server on http://localhost:${info.port}, using copies of production`);
});
