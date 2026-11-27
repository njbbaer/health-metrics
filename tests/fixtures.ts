import { once } from "node:events";
import type { AddressInfo } from "node:net";
import { serve } from "@hono/node-server";
import { test as base, expect } from "@playwright/test";
import { createApp } from "../app.ts";
import { openDb } from "../db.ts";

export { expect };

export const test = base.extend<object, { serverURL: string }>({
  // Each test worker runs its own copy of the app on a free port.
  serverURL: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructuring pattern.
    async ({}, use) => {
      const app = createApp(openDb(":memory:"));
      const server = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
      await once(server, "listening");
      const { port } = server.address() as AddressInfo;
      await use(`http://127.0.0.1:${port}`);
      server.close();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ serverURL }, use) => {
    await use(serverURL);
  },
  // Each test gets a fresh browser context, so it starts from the seed data, and
  // fails on any JavaScript error.
  page: async ({ page }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await use(page);
    expect(errors).toEqual([]);
  },
});
