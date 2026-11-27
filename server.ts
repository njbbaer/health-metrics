import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const port = Number(process.env.PORT ?? 8765);
const db = openDb(process.env.DB_PATH ?? "health.db");

const server = serve({ fetch: createApp(db).fetch, port }, (info) => {
  console.log(`Listening on http://localhost:${info.port}`);
});

// Docker stops containers with SIGTERM, which Node ignores when it's the container's first process.
process.on("SIGTERM", () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
});
