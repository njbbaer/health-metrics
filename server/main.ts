import { serve } from "@hono/node-server";
import { claudeAgent, drawMissingIcons } from "./agent.ts";
import { createApp } from "./app.ts";
import { openDb } from "./db.ts";
import { byEmail, dbPath, readPeople } from "./people.ts";

const port = Number(process.env.PORT ?? 8765);
const people = Object.entries(readPeople()).map(([name, email]) => {
  const db = openDb(dbPath(name));
  return { name, email, db, app: createApp(db, claudeAgent(db, name)) };
});
// Drawings cut off by the last restart start over.
for (const { name, db } of people) drawMissingIcons(db, name);

const server = serve({ fetch: byEmail(people), port }, (info) => {
  console.log(`Listening on http://localhost:${info.port}`);
});

// Docker stops containers with SIGTERM, which Node ignores as the container's first process. Chat
// streams never end on their own, so connections still open a moment after stopping are closed.
process.on("SIGTERM", () => {
  server.close(() => {
    for (const { db } of people) db.close();
    process.exit(0);
  });
  if ("closeAllConnections" in server) setTimeout(() => server.closeAllConnections(), 1000);
});
