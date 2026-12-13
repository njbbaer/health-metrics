import { serve } from "@hono/node-server";
import { claudeAgent } from "./agent.ts";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";

const port = Number(process.env.PORT ?? 8765);
const db = openDb(process.env.DB_PATH ?? "health.db");

const server = serve({ fetch: createApp(db, claudeAgent(db)).fetch, port }, (info) => {
  console.log(`Listening on http://localhost:${info.port}`);
});

// Docker stops containers with SIGTERM, which Node ignores as the container's first process. Chat
// streams never end on their own, so connections still open a moment after stopping are closed.
process.on("SIGTERM", () => {
  server.close(() => {
    db.close();
    process.exit(0);
  });
  if ("closeAllConnections" in server) setTimeout(() => server.closeAllConnections(), 1000);
});
