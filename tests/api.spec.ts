import { expect, test } from "@playwright/test";
import { createApp } from "../app.ts";
import { openDb } from "../db.ts";
import { fakeAgent } from "./fake-agent.ts";

/** A client for a fresh app with an empty database. */
function client() {
  const app = createApp(openDb(":memory:"), fakeAgent());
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
  expect(curl).toEqual({
    status: 201,
    body: {
      id: 1,
      name: "Curl",
      kind: "weighted",
      notes: "",
      minutesPerSet: 2,
      icon: null,
      photo: null,
      tips: [],
      muscles: [],
    },
  });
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
    body: {
      id: 1,
      name: "Hammer Curl",
      kind: "weighted",
      notes: "Neutral grip",
      minutesPerSet: 2,
      icon: null,
      photo: null,
      tips: [],
      muscles: [],
    },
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
    body: { ...created, ...replacement },
  });
  expect(await send("DELETE", `/api/entries/${created.id}`)).toEqual({ status: 204, body: null });
  expect((await send("GET", "/api/data")).body.entries).toEqual([]);
});

test("cardio intervals must match the machine and go in order", async () => {
  const send = client();
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  const stairs = {
    machine: "stairstepper",
    day,
    duration: 1500,
    intervals: [level(0, 8), level(600, 10)],
    notes: "",
  };
  const treadmill = {
    ...stairs,
    machine: "treadmill",
    intervals: [{ start: 0, level: null, speed: 3.3, incline: 10 }],
  };
  const { status, body: created } = await send("POST", "/api/cardio", stairs);
  expect(status).toBe(201);
  for (const intervals of [
    [],
    [level(60, 8)],
    [level(0, 8), level(600, 10), level(600, 9)],
    [level(0, 8), level(600, 10), level(300, 9)],
    [level(0, 8), level(1500, 10)],
    [level(0, 0)],
    [level(0, 26)],
    [{ ...level(0, 8), speed: 3.3 }],
    treadmill.intervals,
    "x",
  ]) {
    expect((await send("POST", "/api/cardio", { ...stairs, intervals })).status).toBe(400);
  }
  expect((await send("POST", "/api/cardio", { ...stairs, duration: 0 })).status).toBe(400);
  expect(await send("PUT", `/api/cardio/${created.id}`, treadmill)).toEqual({
    status: 200,
    body: { ...created, ...treadmill },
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

test("tips are added oldest first and dismissed", async () => {
  const { send, exercise } = await withExercise("weighted");
  const tips = `/api/exercises/${exercise.id}/tips`;
  expect((await send("POST", tips, { text: " Go up 5 lb " })).body.tips).toEqual([
    { id: 1, text: "Go up 5 lb" },
  ]);
  const { status, body } = await send("POST", tips, { text: "Slow down" });
  expect(status).toBe(201);
  expect(body.tips.map((t: { text: string }) => t.text)).toEqual(["Go up 5 lb", "Slow down"]);
  expect((await send("POST", tips, { text: " " })).status).toBe(400);
  expect((await send("POST", "/api/exercises/99/tips", { text: "x" })).status).toBe(404);

  // Dismissing twice is fine, since a second tap may land before the first returns.
  expect((await send("DELETE", "/api/tips/1")).status).toBe(204);
  expect((await send("DELETE", "/api/tips/1")).status).toBe(204);
  expect((await send("DELETE", "/api/tips/99")).status).toBe(404);
  const { body: data } = await send("GET", "/api/data");
  expect(data.exercises[0].tips).toEqual([{ id: 2, text: "Slow down" }]);
});

test("the data load returns every record", async () => {
  const { send, exercise, entry } = await withExercise("weighted");
  await entry([set(30, 10)]);
  await send("POST", "/api/weigh-ins", { day, weight: 182.4, notes: "", ignored: true });
  const { body } = await send("GET", "/api/data");
  // A fixed-width timestamp, so comparing them as strings orders them by time.
  const createdAt = expect.stringMatching(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
  expect(body).toEqual({
    muscles: [],
    exercises: [exercise],
    entries: [{ id: 1, exerciseId: exercise.id, day, notes: "", sets: [set(30, 10)], createdAt }],
    cardio: [],
    weighIns: [{ id: 1, day, weight: 182.4, notes: "", createdAt }],
    dayNotes: {},
  });
});

test("API responses are never cached", async () => {
  const app = createApp(openDb(":memory:"), fakeAgent());
  for (const path of ["/api/data", "/api/nope"]) {
    expect((await app.request(path)).headers.get("cache-control")).toBe("no-store");
  }
});

test("images are stored, served, replaced, and removed", async () => {
  const app = createApp(openDb(":memory:"), fakeAgent());
  await app.request("/api/exercises", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Curl", kind: "weighted", notes: "" }),
  });
  const put = (body: string, type = "image/webp") =>
    app.request("/api/exercises/1/images/icon", {
      method: "PUT",
      headers: { "Content-Type": type },
      body,
    });

  const first = await (await put("first icon")).json();
  expect(first.icon).toMatch(/^\/api\/exercises\/1\/images\/icon\?v=\d+$/);
  expect(first.photo).toBeNull();
  const served = await app.request(first.icon);
  expect(served.headers.get("content-type")).toBe("image/webp");
  expect(served.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
  expect(await served.text()).toBe("first icon");

  await new Promise((resolve) => setTimeout(resolve, 5));
  const second = await (await put("second icon", "image/png")).json();
  expect(second.icon).not.toBe(first.icon);
  const data = await (await app.request("/api/data")).json();
  expect(data.exercises[0].icon).toBe(second.icon);
  expect(await (await app.request(second.icon)).text()).toBe("second icon");

  expect((await app.request("/api/exercises/1/images/icon", { method: "DELETE" })).status).toBe(
    204,
  );
  expect((await app.request(second.icon)).status).toBe(404);
  const after = await (await app.request("/api/data")).json();
  expect(after.exercises[0].icon).toBeNull();
});

test("only images of up to 20 MB are accepted, for existing exercises", async () => {
  const app = createApp(openDb(":memory:"), fakeAgent());
  await app.request("/api/exercises", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "Curl", kind: "weighted", notes: "" }),
  });
  const put = (path: string, body: string | Uint8Array<ArrayBuffer>, type: string) =>
    app.request(path, { method: "PUT", headers: { "Content-Type": type }, body });
  const icon = "/api/exercises/1/images/icon";
  expect((await put(icon, "<svg/>", "text/html")).status).toBe(400);
  expect((await put(icon, "", "image/png")).status).toBe(400);
  expect((await put(icon, new Uint8Array(20 * 1024 * 1024 + 1), "image/jpeg")).status).toBe(413);
  expect((await put("/api/exercises/999/images/icon", "x", "image/png")).status).toBe(404);
  expect((await put("/api/exercises/1/images/banner", "x", "image/png")).status).toBe(404);
});
