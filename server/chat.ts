// The chat's routes. Its screen follows the conversation over server-sent events: `state` with all
// of it on connecting or any change beyond reply text, `text` with each new bit of the last
// message, and `ping` every few seconds.

import { randomUUID } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { type SSEStreamingApi, streamSSE } from "hono/streaming";
import { z } from "zod";
import type { Agent, ChatMessage, UserMessage } from "./agent.ts";
import { addChatPhoto, getChatPhoto } from "./db.ts";
import { IMAGE_TYPES } from "./schemas.ts";

// How often the stream is pinged, so a screen can tell when it's dropped.
const PING_MS = 5_000;

const messageInput = z
  .object({
    text: z.string().trim(),
    photos: z.array(
      z
        .file()
        .mime([...IMAGE_TYPES])
        .min(1),
    ),
  })
  .refine(({ text, photos }) => text || photos.length, "The message is empty.");

type State = {
  messages: ChatMessage[];
  // Whether a reply is being written, what it's doing when not writing, and why the last failed.
  busy: boolean;
  status: string;
  error: string;
};

export function chat(agent: Agent, db: DatabaseSync) {
  const routes = new Hono();
  const screens = new Set<SSEStreamingApi>();
  let loaded: Promise<State> | undefined;
  let stopReply: AbortController | null = null;
  let replying = Promise.resolve();

  // The conversation loads when it's first needed. A failed load is tried again the next time.
  function conversation() {
    loaded ??= agent.history().then(
      (messages) => ({ messages, busy: false, status: "", error: "" }),
      (error) => {
        loaded = undefined;
        throw error;
      },
    );
    return loaded;
  }

  function send(event: "state" | "text", data: unknown) {
    for (const screen of screens) screen.writeSSE({ event, data: JSON.stringify(data) });
  }

  // Everything before the first await runs at once, so a second message can't start another reply.
  async function reply(state: State, message: UserMessage) {
    const answer = { role: "assistant" as const, text: "" };
    state.messages.push({ role: "user", ...message }, answer);
    Object.assign(state, { busy: true, status: "Thinking", error: "" });
    send("state", state);
    stopReply = new AbortController();
    try {
      for await (const event of agent.reply(message, stopReply.signal)) {
        if (event.type === "text") {
          answer.text += event.text;
          send("text", event.text);
        } else if (event.status !== state.status) {
          state.status = event.status;
          send("state", state);
        }
      }
    } catch (error) {
      console.error(error);
      state.error = (error as Error).message;
    } finally {
      if (!answer.text) state.messages.splice(state.messages.indexOf(answer), 1);
      Object.assign(state, { busy: false, status: "" });
      stopReply = null;
      send("state", state);
    }
  }

  function notBusy(state: State) {
    if (state.busy) throw new HTTPException(409, { message: "Claude is still replying." });
  }

  routes.get("/", (c) =>
    streamSSE(c, async (stream) => {
      stream.onAbort(() => {
        screens.delete(stream);
      });
      const state = await conversation();
      if (stream.aborted) return;
      // The screen is added as soon as it's sent the conversation, so it gets every event after.
      stream.writeSSE({ event: "state", data: JSON.stringify(state) });
      screens.add(stream);
      while (!stream.aborted) {
        await stream.sleep(PING_MS);
        await stream.writeSSE({ event: "ping", data: "" });
      }
    }),
  );

  routes.post("/", async (c) => {
    const form = await c.req.formData().catch(() => {
      throw new HTTPException(400, { message: "The message isn't a form." });
    });
    const { text, photos } = messageInput.parse({
      text: form.get("text") ?? "",
      photos: form.getAll("photo"),
    });
    const images = await Promise.all(
      photos.map(async (photo) => ({ bytes: await photo.bytes(), type: photo.type })),
    );
    const state = await conversation();
    notBusy(state);
    // Nothing waits from here on, so no other message can start a reply first.
    const ids = images.map(({ bytes, type }) => addChatPhoto(db, bytes, type));
    replying = reply(state, { id: randomUUID(), text, photos: ids });
    return c.body(null, 204);
  });

  // A photo's id is never used again, so browsers can keep it for good. Each person's photos share
  // ids, so only their browser keeps them, not Cloudflare.
  routes.get("/photos/:id{[0-9]+}", (c) => {
    const photo = getChatPhoto(db, Number(c.req.param("id")));
    if (!photo) throw new HTTPException(404, { message: "Not found" });
    c.header("Content-Type", photo.contentType);
    c.header("Cache-Control", "private, max-age=31536000, immutable");
    return c.body(new Uint8Array(photo.image));
  });

  routes.post("/stop", (c) => {
    stopReply?.abort();
    return c.body(null, 204);
  });

  // Takes back the user's last message and the reply to it, which is stopped first, and gives the
  // message back to be edited.
  routes.post("/take-back", async (c) => {
    const state = await conversation();
    stopReply?.abort();
    await replying;
    notBusy(state);
    const message = state.messages.findLast(({ role }) => role === "user");
    if (message?.role !== "user") {
      throw new HTTPException(409, { message: "There's no message to take back." });
    }
    state.busy = true;
    try {
      await agent.takeBack(message.id);
      Object.assign(state, { messages: await agent.history(), error: "" });
    } finally {
      // Sent even after a failure, since a screen that connected meanwhile saw it busy.
      state.busy = false;
      send("state", state);
    }
    return c.json({ text: message.text, photos: message.photos });
  });

  // A new chat. The conversation counts as busy while it's archived, so no reply starts in it.
  routes.delete("/", async (c) => {
    const state = await conversation();
    notBusy(state);
    state.busy = true;
    try {
      await agent.clear();
      Object.assign(state, { messages: [], error: "" });
    } finally {
      state.busy = false;
      send("state", state);
    }
    return c.body(null, 204);
  });

  return routes;
}
