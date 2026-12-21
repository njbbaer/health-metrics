import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import type { Agent } from "./agent.ts";
import { api } from "./api.ts";
import { iconsDir, savedIcons, symbols } from "./icons.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const PAGE = `${ROOT}templates/index.html`;
// Packages' browser builds, served as if they were the app's own modules.
const PACKAGES: Record<string, string> = {
  "/static/alpine.js": `${ROOT}node_modules/alpinejs/dist/module.esm.min.js`,
  "/static/marked.js": `${ROOT}node_modules/marked/lib/marked.esm.js`,
};
const STATIC_URL = /(?<=(?:src|href)=")\/static\/[^"]+/g;
// Changes on every restart, and so every deploy, so an open page can tell its code is old.
const VERSION = Date.now().toString(36);

export function createApp(db: DatabaseSync, agent: Agent) {
  const app = new Hono();

  app.use("/api/*", async (c, next) => {
    await next();
    c.header("App-Version", VERSION);
  });
  app.route("/api", api(db, agent));

  // A URL with a fingerprint always serves the same content, so browsers can keep it for a year.
  app.use("/static/*", async (c, next) => {
    await next();
    if (c.res.ok) {
      c.header(
        "Cache-Control",
        c.req.query("v") ? "public, max-age=31536000, immutable" : "no-cache",
      );
    }
  });
  for (const [url, path] of Object.entries(PACKAGES)) app.get(url, serveStatic({ path }));
  app.use("/static/*", serveStatic({ root: ROOT }));
  app.get("/static/*", (c) => c.notFound());

  // Every other URL gets the app page, which picks the screen from the URL.
  app.get("*", async (c) => {
    c.header("Cache-Control", "no-cache");
    return c.html(await appPage(iconsDir(db)));
  });

  return app;
}

/**
 * The app page, with a fingerprint of each static file's contents added to its URL and the saved
 * icons in its sprite.
 */
async function appPage(icons: string | null) {
  const page = await readFile(PAGE, "utf8");
  const urls = new Set(page.match(STATIC_URL));
  const fingerprints = new Map(
    await Promise.all([...urls].map(async (url) => [url, await fingerprint(url)] as const)),
  );
  return page
    .replace(STATIC_URL, (url) => `${url}?v=${fingerprints.get(url)}`)
    .replace("{{version}}", VERSION)
    .replace("{{icons}}", () => symbols(savedIcons(icons)));
}

async function fingerprint(url: string) {
  const file = PACKAGES[url] ?? ROOT + url.slice(1);
  return createHash("sha256")
    .update(await readFile(file))
    .digest("hex")
    .slice(0, 10);
}
