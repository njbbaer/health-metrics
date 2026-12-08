// The chat's routes, and its conversation as the screen shows it. The screen follows the
// conversation over server-sent events: a `state` event with all of it when the screen connects
// and whenever more than a reply's text changes, and a `text` event with each bit of reply text as
// it's written, which goes on the end of the last message.

import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { type SSEStreamingApi, streamSSE } from "hono/streaming";
import { z } from "zod";
import type { Agent, ChatMessage } from "./agent.ts";

// Proxies close connections that are quiet for too long, after 100 seconds on Cloudflare.
const KEEPALIVE_MS = 30_000;

const messageInput = z.object({ text: z.string().trim().min(1) });

type State = {
  messages: ChatMessage[];
  // Whether a reply is being written, what it's doing when it isn't writing, and why the last
  // one failed.
  busy: boolean;
  status: string;
  error: string;
};

export function chat(agent: Agent) {
  const routes = new Hono();
  const screens = new Set<SSEStreamingApi>();
  let loaded: Promise<State> | undefined;
  let stopReply: AbortController | null = null;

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

  // Everything before the first await runs as soon as it's called, so a second message can't
  // start another reply.
  async function reply(state: State, text: string) {
    const answer = { role: "assistant" as const, text: "" };
    state.messages.push({ role: "user", text }, answer);
    Object.assign(state, { busy: true, status: "Thinking", error: "" });
    send("state", state);
    stopReply = new AbortController();
    try {
      for await (const event of agent.reply(text, stopReply.signal)) {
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
        await stream.sleep(KEEPALIVE_MS);
        await stream.write(": keepalive\n\n");
      }
    }),
  );

  routes.post("/", async (c) => {
    const { text } = messageInput.parse(await c.req.json());
    const state = await conversation();
    notBusy(state);
    reply(state, text);
    return c.body(null, 204);
  });

  routes.post("/stop", (c) => {
    stopReply?.abort();
    return c.body(null, 204);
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
    }
    send("state", state);
    return c.body(null, 204);
  });

  return routes;
}
