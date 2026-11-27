import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";

const ROOT = fileURLToPath(new URL(".", import.meta.url));
const PAGE = `${ROOT}templates/index.html`;
const ALPINE = `${ROOT}node_modules/alpinejs/dist/cdn.min.js`;

export const app = new Hono();

app.get("/static/alpine.js", serveStatic({ path: ALPINE }));
app.use("/static/*", serveStatic({ root: ROOT }));
app.get("/static/*", (c) => c.notFound());

// Every other URL gets the app page, which picks the screen from the URL.
app.get("*", async (c) => c.html(await readFile(PAGE, "utf8")));
