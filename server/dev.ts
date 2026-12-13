// Runs the app on .dev/health.db, a local copy of production's database, with a banner saying so.
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { Hono } from "hono";
import { claudeAgent } from "./agent.ts";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const DB = ".dev/health.db";
const port = Number(process.env.PORT ?? 8765);

// Runs in the production container and writes a consistent copy of its database to stdout.
// Opening it read-only means the copy can't change production.
const SNAPSHOT = `
import { readFileSync, rmSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
const path = "/tmp/snapshot-" + process.pid + ".db";
const db = new DatabaseSync(process.env.DB_PATH, { readOnly: true });
db.exec("VACUUM INTO '" + path + "'");
db.close();
process.stdout.write(readFileSync(path));
rmSync(path);
`;

function snapshot() {
  return execFileSync(
    "ssh",
    ["homeworld", "docker exec -i health-metrics node --input-type=module"],
    { input: SNAPSHOT, maxBuffer: 1024 ** 3 },
  );
}

// Replaces the copy, which must be closed. A new file means its creation time is when it was copied.
function install(copy: Buffer) {
  mkdirSync(dirname(DB), { recursive: true });
  for (const suffix of ["-wal", "-shm"]) rmSync(DB + suffix, { force: true });
  writeFileSync(`${DB}.tmp`, copy);
  renameSync(`${DB}.tmp`, DB);
}

if (!existsSync(DB)) install(snapshot());
let db: DatabaseSync = openDb(DB);
let app = createApp(db, claudeAgent(db));

// How long ago, e.g. "5 minutes ago", in the largest whole unit up to days.
function ago(date: Date) {
  const minutes = Math.floor((Date.now() - date.getTime()) / 60_000);
  const format = new Intl.RelativeTimeFormat("en");
  if (minutes < 1) return "just now";
  if (minutes < 60) return format.format(-minutes, "minute");
  if (minutes < 24 * 60) return format.format(-Math.floor(minutes / 60), "hour");
  return format.format(-Math.floor(minutes / (24 * 60)), "day");
}

function banner() {
  const copied = ago(statSync(DB).birthtime);
  const reset = `this.disabled = true; this.textContent = "Resetting…";
    fetch("/dev/reset", { method: "POST" })
      .then((r) => (r.ok ? location.reload() : Promise.reject()))
      .catch(() => { this.textContent = "Reset failed"; })`;
  return `
    <div style="display: flex; align-items: center; gap: 0.75rem; padding: 0.375rem 1rem; background: var(--color-warning); color: var(--color-warning-content); font-size: 0.875rem">
      <span style="flex: 1"><b>Dev</b> · copied from production ${copied}</span>
      <button class="btn btn-sm btn-neutral" onclick='${reset}'>Reset</button>
    </div>
    <style>
      body { display: flex; flex-direction: column; }
      body > [x-data="app()"] { flex: 1; min-height: 0; }
    </style>`;
}

const dev = new Hono();

// The fresh copy is fetched before the current one is closed, so a failed copy changes nothing.
dev.post("/dev/reset", (c) => {
  const copy = snapshot();
  db.close();
  install(copy);
  db = openDb(DB);
  app = createApp(db, claudeAgent(db));
  return c.body(null, 204);
});

dev.all("*", async (c) => {
  const res = await app.fetch(c.req.raw);
  if (!res.headers.get("Content-Type")?.startsWith("text/html")) return res;
  const html = (await res.text()).replace(/<body[^>]*>/, (body) => body + banner());
  const headers = new Headers(res.headers);
  headers.delete("Content-Length");
  return new Response(html, { status: res.status, headers });
});

serve({ fetch: dev.fetch, port }, (info) => {
  console.log(`Dev server on http://localhost:${info.port}, using a copy of production`);
});
