import { expect, test } from "@playwright/test";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { fakeAgent } from "./fake-agent.ts";

const app = createApp(openDb(":memory:"), fakeAgent());

test("the app page is checked on every load", async () => {
  const response = await app.request("/entries/1");
  expect(response.headers.get("cache-control")).toBe("no-cache");
});

test("the page and API replies carry the same version, so an open page can tell it's old", async () => {
  const page = await (await app.request("/")).text();
  const version = page.match(/<meta name="app-version" content="([^"]+)">/)?.[1];
  expect(version).toMatch(/^[0-9a-z]+$/);
  const response = await app.request("/api/data");
  expect(response.headers.get("app-version")).toBe(version);
});

test("static files have fingerprinted URLs and are kept for a year", async () => {
  const page = await (await app.request("/")).text();
  const urls = page.match(/(?<=(?:src|href)=")\/static\/[^"]+/g) ?? [];
  expect(urls).toHaveLength(4);
  for (const url of urls) {
    expect(url).toMatch(/\?v=[0-9a-f]{10}$/);
    const response = await app.request(url);
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  }
});
