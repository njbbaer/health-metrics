import type { DatabaseSync } from "node:sqlite";
import { type Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { HTTPException } from "hono/http-exception";
import { ZodError, z } from "zod";
import type { Agent } from "./agent.ts";
import { chat } from "./chat.ts";
import {
  addTip,
  createCardio,
  createEntry,
  createWeighIn,
  DuplicateNameError,
  deleteCardio,
  deleteEntry,
  deleteImage,
  deleteWeighIn,
  dismissTip,
  getExercise,
  getImage,
  loadData,
  setDayNote,
  setImage,
  updateCardio,
  updateEntry,
  updateExercise,
  updateWeighIn,
} from "./db.ts";
import { iconsDir, savedIcons, symbols } from "./icons.ts";
import {
  cardioInput,
  day,
  dayNoteInput,
  entryInput,
  exerciseUpdate,
  IMAGE_TYPES,
  type ImageKind,
  tipInput,
  weighInInput,
} from "./schemas.ts";

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

export function api(db: DatabaseSync, agent: Agent) {
  const api = new Hono();

  // Browsers may otherwise answer from cache, as on back and forward. Images set their own caching.
  api.use(async (c, next) => {
    await next();
    if (!c.res.headers.has("Cache-Control")) c.header("Cache-Control", "no-store");
  });

  // The saved icons come along as symbols, so new and redrawn ones show when the data reloads.
  api.get("/data", (c) => {
    return c.json({ ...loadData(db), icons: symbols(savedIcons(iconsDir(db))) });
  });
  // Answers with nothing but the version every API reply carries.
  api.get("/version", (c) => c.body(null, 204));

  api.put("/exercises/:id{[0-9]+}", async (c) => {
    return c.json(found(updateExercise(db, id(c), exerciseUpdate.parse(await c.req.json()))));
  });

  api.post("/exercises/:id{[0-9]+}/tips", async (c) => {
    const { text } = tipInput.parse(await c.req.json());
    found(getExercise(db, id(c)));
    return c.json(addTip(db, id(c), text), 201);
  });
  api.delete("/tips/:id{[0-9]+}", (c) => deleted(c, dismissTip(db, id(c))));

  // An image's URL changes when it's replaced, so a URL with a version is kept for a year. Each
  // person's images share URLs, so only their browser keeps them, not Cloudflare.
  const imagePath = "/exercises/:id{[0-9]+}/images/:kind{icon|photo}";
  const kind = (c: Context) => c.req.param("kind") as ImageKind;
  api.get(imagePath, (c) => {
    const { image, contentType } = found(getImage(db, id(c), kind(c)));
    c.header("Content-Type", contentType);
    c.header(
      "Cache-Control",
      c.req.query("v") ? "private, max-age=31536000, immutable" : "no-cache",
    );
    return c.body(new Uint8Array(image));
  });
  api.put(
    imagePath,
    bodyLimit({
      maxSize: MAX_IMAGE_BYTES,
      onError: (c) => c.json({ error: "The image is larger than 20 MB" }, 413),
    }),
    async (c) => {
      const contentType = c.req.header("Content-Type") ?? "";
      if (!isImageType(contentType)) {
        throw new HTTPException(400, { message: "The image must be a JPEG, PNG, GIF, or WebP" });
      }
      found(getExercise(db, id(c)));
      const bytes = new Uint8Array(await c.req.arrayBuffer());
      if (!bytes.length) throw new HTTPException(400, { message: "The image is empty" });
      return c.json(setImage(db, id(c), kind(c), bytes, contentType));
    },
  );
  api.delete(imagePath, (c) => deleted(c, deleteImage(db, id(c), kind(c))));

  // An entry's sets are checked against its exercise's kind.
  async function entryBody(c: Context) {
    const body = await c.req.json();
    const exercise = getExercise(db, Number(body?.exerciseId));
    if (!exercise) throw new HTTPException(400, { message: "No such exercise" });
    return entryInput(exercise.kind).parse(body);
  }
  api.post("/entries", async (c) => c.json(createEntry(db, await entryBody(c)), 201));
  api.put("/entries/:id{[0-9]+}", async (c) => {
    return c.json(found(updateEntry(db, id(c), await entryBody(c))));
  });
  api.delete("/entries/:id{[0-9]+}", (c) => deleted(c, deleteEntry(db, id(c))));

  api.post("/cardio", async (c) => {
    return c.json(createCardio(db, cardioInput.parse(await c.req.json())), 201);
  });
  api.put("/cardio/:id{[0-9]+}", async (c) => {
    return c.json(found(updateCardio(db, id(c), cardioInput.parse(await c.req.json()))));
  });
  api.delete("/cardio/:id{[0-9]+}", (c) => deleted(c, deleteCardio(db, id(c))));

  api.post("/weigh-ins", async (c) => {
    return c.json(createWeighIn(db, weighInInput.parse(await c.req.json())), 201);
  });
  api.put("/weigh-ins/:id{[0-9]+}", async (c) => {
    return c.json(found(updateWeighIn(db, id(c), weighInInput.parse(await c.req.json()))));
  });
  api.delete("/weigh-ins/:id{[0-9]+}", (c) => deleted(c, deleteWeighIn(db, id(c))));

  api.put("/days/:day/note", async (c) => {
    const date = day.parse(c.req.param("day"));
    const { notes } = dayNoteInput.parse(await c.req.json());
    setDayNote(db, date, notes);
    return c.json({ day: date, notes });
  });

  // For changes made outside the app, which it doesn't see.
  api.post("/icons/draw-missing", (c) => {
    agent.drawMissingIcons();
    return c.body(null, 202);
  });

  api.route("/chat", chat(agent, db));

  api.all("*", () => {
    throw new HTTPException(404, { message: "Not found" });
  });

  api.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    if (error instanceof ZodError) return c.json({ error: z.prettifyError(error) }, 400);
    if (error instanceof SyntaxError) return c.json({ error: "Invalid JSON" }, 400);
    if (error instanceof DuplicateNameError) {
      return c.json({ error: "An exercise with that name already exists." }, 409);
    }
    console.error(error);
    return c.json({ error: "Something went wrong" }, 500);
  });

  return api;
}

function isImageType(type: string) {
  return (IMAGE_TYPES as readonly string[]).includes(type);
}

function id(c: Context) {
  return Number(c.req.param("id"));
}

function found<T>(record: T | undefined): T {
  if (record === undefined) throw new HTTPException(404, { message: "Not found" });
  return record;
}

function deleted(c: Context, existed: boolean) {
  if (!existed) throw new HTTPException(404, { message: "Not found" });
  return c.body(null, 204);
}
