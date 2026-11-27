import { serve } from "@hono/node-server";
import { app } from "./app.ts";

const port = Number(process.env.PORT ?? 8765);

const server = serve({ fetch: app.fetch, port }, (info) => {
  console.log(`Listening on http://localhost:${info.port}`);
});

// Docker stops containers with SIGTERM, which Node ignores when it's the container's first process.
process.on("SIGTERM", () => {
  server.close(() => process.exit(0));
});
