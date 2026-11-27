import { expect, test } from "@playwright/test";
import { createApp } from "../app.ts";
import { openDb } from "../db.ts";

/** A client for a fresh app with an empty database. */
function client() {
  const app = createApp(openDb(":memory:"));
  return async (method: string, path: string, body?: unknown) => {
    const response = await app.request(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: typeof body === "string" || body === undefined ? body : JSON.stringify(body),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
}

const day = "2026-11-27";
const set = (weight: number | null, reps: number | null, duration: number | null = null) => ({
  weight,
  reps,
  duration,
});

async function withExercise(kind: string) {
  const send = client();
  const { body: exercise } = await send("POST", "/api/exercises", {
    name: "Something",
    kind,
    notes: "",
  });
  const entry = (sets: unknown[]) =>
    send("POST", "/api/entries", { exerciseId: exercise.id, day, notes: "", sets });
  return { send, exercise, entry };
}

test("unknown paths, IDs, and records get JSON 404s", async () => {
  const send = client();
  expect(await send("GET", "/api/nope")).toEqual({ status: 404, body: { error: "Not found" } });
  expect((await send("PUT", "/api/weigh-ins/abc", { day, weight: 182, notes: "" })).status).toBe(
    404,
  );
  expect((await send("PUT", "/api/weigh-ins/999", { day, weight: 182, notes: "" })).status).toBe(
    404,
  );
  expect((await send("DELETE", "/api/cardio/999")).status).toBe(404);
});

test("malformed JSON and invalid values get 400s", async () => {
  const send = client();
  expect(await send("POST", "/api/weigh-ins", "{not json")).toEqual({
    status: 400,
    body: { error: "Invalid JSON" },
  });
  for (const weighIn of [
    { day, weight: 0, notes: "" },
    { day: "2026-02-30", weight: 182, notes: "" },
    { day, weight: "182", notes: "" },
    { day, weight: 182 },
  ]) {
    expect((await send("POST", "/api/weigh-ins", weighIn)).status).toBe(400);
  }
});

test("exercise names must be unique and non-empty", async () => {
  const send = client();
  const curl = await send("POST", "/api/exercises", {
    name: " Curl ",
    kind: "weighted",
    notes: "",
  });
  expect(curl).toEqual({ status: 201, body: { id: 1, name: "Curl", kind: "weighted", notes: "" } });
  expect(
    (await send("POST", "/api/exercises", { name: "CURL", kind: "weighted", notes: "" })).status,
  ).toBe(409);
  expect(
    (await send("POST", "/api/exercises", { name: " ", kind: "weighted", notes: "" })).status,
  ).toBe(400);
  expect(
    (await send("POST", "/api/exercises", { name: "Row", kind: "cardio", notes: "" })).status,
  ).toBe(400);
  expect(
    await send("PUT", "/api/exercises/1", { name: "Hammer Curl", notes: "Neutral grip" }),
  ).toEqual({
    status: 200,
    body: { id: 1, name: "Hammer Curl", kind: "weighted", notes: "Neutral grip" },
  });
});

test("weighted sets need a weight and whole reps", async () => {
  const { entry } = await withExercise("weighted");
  expect((await entry([set(30, 10)])).status).toBe(201);
  expect((await entry([set(null, 10)])).status).toBe(400);
  expect((await entry([set(-5, 10)])).status).toBe(400);
  expect((await entry([set(30, 8.5)])).status).toBe(400);
  expect((await entry([set(30, 10, 60)])).status).toBe(400);
});

test("bodyweight sets take optional added weight, negative for assist", async () => {
  const { entry } = await withExercise("bodyweight");
  expect((await entry([set(null, 10), set(25, 8), set(-50, 8)])).status).toBe(201);
  expect((await entry([set(null, null)])).status).toBe(400);
});

test("timed sets need a whole number of seconds and no reps", async () => {
  const { entry } = await withExercise("timed");
  expect((await entry([set(null, null, 60), set(25, null, 45)])).status).toBe(201);
  expect((await entry([set(null, 10, 60)])).status).toBe(400);
  expect((await entry([set(null, null, 59.5)])).status).toBe(400);
});

test("an entry needs an existing exercise and at least one set", async () => {
  const { send, entry } = await withExercise("weighted");
  expect(await entry([])).toMatchObject({ status: 400 });
  expect(
    await send("POST", "/api/entries", { exerciseId: 999, day, notes: "", sets: [set(30, 10)] }),
  ).toEqual({ status: 400, body: { error: "No such exercise" } });
});

test("entries are replaced and deleted", async () => {
  const { send, exercise, entry } = await withExercise("weighted");
  const { body: created } = await entry([set(30, 10), set(30, 9)]);
  const replacement = { exerciseId: exercise.id, day, notes: "Lighter", sets: [set(25, 12)] };
  expect(await send("PUT", `/api/entries/${created.id}`, replacement)).toEqual({
    status: 200,
    body: { id: created.id, ...replacement },
  });
  expect(await send("DELETE", `/api/entries/${created.id}`)).toEqual({ status: 204, body: null });
  expect((await send("GET", "/api/data")).body.entries).toEqual([]);
});

test("cardio fields must match the machine", async () => {
  const send = client();
  const stairs = {
    machine: "stairstepper",
    day,
    duration: 1500,
    level: 8,
    steps: 1870,
    distance: null,
    speed: null,
    incline: null,
    notes: "",
  };
  const treadmill = {
    ...stairs,
    machine: "treadmill",
    level: null,
    steps: null,
    distance: 1.1,
    speed: 3.3,
    incline: 10,
  };
  const { status, body: created } = await send("POST", "/api/cardio", stairs);
  expect(status).toBe(201);
  expect((await send("POST", "/api/cardio", { ...stairs, speed: 3.3 })).status).toBe(400);
  expect((await send("POST", "/api/cardio", { ...treadmill, distance: null })).status).toBe(400);
  expect((await send("POST", "/api/cardio", { ...stairs, duration: 0 })).status).toBe(400);
  expect(await send("PUT", `/api/cardio/${created.id}`, treadmill)).toEqual({
    status: 200,
    body: { id: created.id, ...treadmill },
  });
});

test("day notes are trimmed, and an empty note removes it", async () => {
  const send = client();
  expect(await send("PUT", `/api/days/${day}/note`, { notes: "  Sick " })).toEqual({
    status: 200,
    body: { day, notes: "Sick" },
  });
  expect((await send("GET", "/api/data")).body.dayNotes).toEqual({ [day]: "Sick" });
  await send("PUT", `/api/days/${day}/note`, { notes: "" });
  expect((await send("GET", "/api/data")).body.dayNotes).toEqual({});
  expect((await send("PUT", "/api/days/yesterday/note", { notes: "x" })).status).toBe(400);
});

test("the data load returns every record", async () => {
  const { send, exercise, entry } = await withExercise("weighted");
  await entry([set(30, 10)]);
  await send("POST", "/api/weigh-ins", { day, weight: 182.4, notes: "", ignored: true });
  const { body } = await send("GET", "/api/data");
  expect(body).toEqual({
    exercises: [exercise],
    entries: [{ id: 1, exerciseId: exercise.id, day, notes: "", sets: [set(30, 10)] }],
    cardio: [],
    weighIns: [{ id: 1, day, weight: 182.4, notes: "" }],
    dayNotes: {},
  });
});

test("API responses are never cached", async () => {
  const app = createApp(openDb(":memory:"));
  for (const path of ["/api/data", "/api/nope"]) {
    expect((await app.request(path)).headers.get("cache-control")).toBe("no-store");
  }
});
