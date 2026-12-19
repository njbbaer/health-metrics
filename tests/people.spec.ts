import { expect, test } from "@playwright/test";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
import { byEmail, readPeople } from "../server/people.ts";
import { fakeAgent } from "./fake-agent.ts";

// Ann and Bob each with their own database, one exercise apart.
function people() {
  return ["ann", "bob"].map((name) => {
    const db = openDb(":memory:");
    db.prepare("INSERT INTO exercises (name, kind) VALUES (?, 'weighted')").run(`${name}'s curl`);
    return { email: `${name}@example.com`, app: createApp(db, fakeAgent()) };
  });
}

test("each request goes to the app of the person who signed in", async () => {
  const fetch = byEmail(people());
  const exercises = async (email: string) => {
    const headers = { "Cf-Access-Authenticated-User-Email": email };
    const response = await fetch(new Request("http://app/api/data", { headers }));
    return (await response.json()).exercises.map((e: { name: string }) => e.name);
  };
  expect(await exercises("ann@example.com")).toEqual(["ann's curl"]);
  expect(await exercises("Bob@Example.com")).toEqual(["bob's curl"]);
});

test("a request from anyone else is turned away", async () => {
  const fetch = byEmail(people());
  const stranger = { "Cf-Access-Authenticated-User-Email": "eve@example.com" };
  expect((await fetch(new Request("http://app/api/data", { headers: stranger }))).status).toBe(403);
  expect((await fetch(new Request("http://app/api/data"))).status).toBe(403);
});

test("people are read from a JSON object of names and emails", () => {
  expect(readPeople('{"ann": "ann@example.com"}')).toEqual({ ann: "ann@example.com" });
  expect(() => readPeople("")).toThrow(/Set PEOPLE/);
  expect(() => readPeople('{"Ann": "ann@example.com"}')).toThrow();
  expect(() => readPeople('{"ann": "not an email"}')).toThrow();
});
