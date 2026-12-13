import { once } from "node:events";
import type { AddressInfo } from "node:net";
import type { DatabaseSync } from "node:sqlite";
import { serve } from "@hono/node-server";
import { test as base, expect } from "@playwright/test";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { type FakeAgent, fakeAgent } from "./fake-agent.ts";
import { seed } from "./seed.ts";

export { expect };

type Fixtures = {
  db: DatabaseSync;
  agent: FakeAgent;
  serverURL: string;
  expectedErrors: RegExp[];
};

export const test = base.extend<Fixtures>({
  // Console errors a test causes on purpose, such as a request it makes fail.
  expectedErrors: [[], { option: true }],
  // Each test gets its own seeded database and its own copy of the app on a free port.
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructuring pattern.
  db: async ({}, use) => {
    const db = openDb(":memory:");
    seed(db);
    await use(db);
    db.close();
  },
  // biome-ignore lint/correctness/noEmptyPattern: Playwright requires a destructuring pattern.
  agent: async ({}, use) => {
    await use(fakeAgent());
  },
  serverURL: async ({ db, agent }, use) => {
    const server = serve({ fetch: createApp(db, agent).fetch, port: 0, hostname: "127.0.0.1" });
    await once(server, "listening");
    const { port } = server.address() as AddressInfo;
    await use(`http://127.0.0.1:${port}`);
    server.close();
  },
  baseURL: async ({ serverURL }, use) => {
    await use(serverURL);
  },
  // Each test gets a fresh browser context, and fails on any JavaScript error it didn't expect.
  page: async ({ page, expectedErrors }, use) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => {
      if (message.type() === "error") errors.push(message.text());
    });
    await use(page);
    expect(errors.filter((error) => !expectedErrors.some((e) => e.test(error)))).toEqual([]);
  },
});
