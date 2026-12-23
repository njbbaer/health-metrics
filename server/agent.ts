// The chat's agent: Claude through the Agent SDK, on the account the server signs in to. Each
// conversation is an Agent SDK session, kept in Claude Code's config directory.

import type { UUID } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { fileURLToPath } from "node:url";
import {
  archiveSession,
  createSdkMcpServer,
  deleteSession,
  forkSession,
  getSessionMessages,
  listSessions,
  type Options,
  query,
  type SDKMessage,
  type SDKUserMessage,
  type SessionMessage,
  tool,
} from "@anthropic-ai/claude-agent-sdk";
import { z } from "zod";
import { blobSizes, getChatPhoto, getImage, runSql } from "./db.ts";
import { allIcons, examples, iconsDir, measure, RULES, saveIcon, sheet } from "./icons.ts";
import { localDay, memoryList } from "./memories.ts";
import type { ImageType } from "./schemas.ts";
import { SQL_FUNCTIONS } from "./sql-functions.ts";

// The chat's own instructions, then the rules for the app's data that any agent follows.
const INSTRUCTIONS = ["CHAT.md", "DATA.md"].map(
  (file) => new URL(`../prompts/${file}`, import.meta.url),
);
// The most a tool result says, so one broad query can't flood the conversation.
const MAX_RESULT = 50_000;
// The app's code, which the chat can read and search to explain how the app works things out.
// Nothing else on disk is readable, including the chat's own sign-in in CLAUDE_CONFIG_DIR.
const CODE = fileURLToPath(new URL("..", import.meta.url));

/** A message the user sends, with its id in the session and its photos' ids in `chat_photos`. */
export type UserMessage = { id: string; text: string; photos: number[] };

/** A message in the chat. */
export type ChatMessage = ({ role: "user" } & UserMessage) | { role: "assistant"; text: string };

// Each photo in a message comes after a note of its id.
const photoNote = (id: number) => `[Photo ${id}]`;
const PHOTO_NOTE = /^\[Photo (\d+)\]$/;

// As the agent replies, it writes more of its reply or starts a step, which the chat shows as a
// status. An empty status means it's writing.
export type AgentEvent = { type: "text"; text: string } | { type: "status"; status: string };

export type Agent = {
  /** The conversation so far, oldest first. */
  history(): Promise<ChatMessage[]>;
  /** Replies to the user's message as it goes. When `signal` aborts, it stops without an error. */
  reply(message: UserMessage, signal: AbortSignal): AsyncIterable<AgentEvent>;
  /** Starts a new conversation and archives the old one. */
  clear(): Promise<void>;
  /** Takes the user's message with this id out of the conversation, with everything after it. */
  takeBack(id: string): Promise<void>;
  /** Starts drawing an icon for each exercise that shows none, without waiting for them. */
  drawMissingIcons(): void;
};

// Sessions are filed by the directory they ran in, so each person's chat runs in an empty one of
// its own, and their sessions are the only ones filed under it.
const chatDir = (person: string) => join(tmpdir(), "health-metrics-chat", person);

export function claudeAgent(db: DatabaseSync, person: string): Agent {
  const dir = chatDir(person);
  // The conversation's session: undefined until it's looked up, and null before its first message.
  // Every other session is archived.
  let session: string | null | undefined;

  async function current() {
    if (session === undefined) {
      const sessions = await listSessions({ dir, includeWorktrees: false });
      session = sessions.find(({ archived }) => !archived)?.sessionId ?? null;
    }
    return session;
  }

  return {
    async history() {
      const id = await current();
      return id ? chatMessages(await getSessionMessages(id, { dir })) : [];
    },

    async *reply(message, signal) {
      const abortController = new AbortController();
      const abort = () => abortController.abort();
      signal.addEventListener("abort", abort);
      const events = replyEvents();
      try {
        // The temp directory may have been cleaned out since the last reply.
        mkdirSync(dir, { recursive: true });
        const resume = (await current()) ?? undefined;
        for await (const sdkMessage of query({
          prompt: prompt(db, message),
          options: { ...options(db, dir), resume, abortController },
        })) {
          if (sdkMessage.type === "system" && sdkMessage.subtype === "init") {
            session = sdkMessage.session_id;
          }
          yield* events(sdkMessage);
        }
      } catch (error) {
        if (!signal.aborted) throw error;
      } finally {
        signal.removeEventListener("abort", abort);
        drawMissingIcons(db, person);
      }
    },

    async clear() {
      const id = await current();
      if (id) await archiveSession(id, { dir });
      session = null;
    },

    // The conversation goes on in a copy of itself up to the message, and the original is
    // deleted. A message that failed before the session got it has nothing to take back.
    async takeBack(id) {
      const original = await current();
      if (!original) return;
      const history = await getSessionMessages(original, { dir });
      const at = history.findIndex((message) => message.uuid === id);
      if (at < 0) return;
      const before = history[at - 1];
      session = before
        ? (await forkSession(original, { dir, upToMessageId: before.uuid })).sessionId
        : null;
      await deleteSession(original, { dir });
    },

    drawMissingIcons() {
      drawMissingIcons(db, person);
    },
  };
}

// New exercises' icons are drawn by the chat in conversations of its own, which no one reads, one
// at a time so each sees the last. A drawing that fails isn't tried again until the app restarts.
let drawing = Promise.resolve();
const tried = new Set<string>();

/** Draws an icon for each of the person's exercises that shows none, after any drawings queued. */
export function drawMissingIcons(db: DatabaseSync, person: string) {
  drawing = drawing
    .then(async () => {
      for (;;) {
        const exercise = missingIcons(db).find(({ id }) => !tried.has(`${person}/${id}`));
        if (!exercise) return;
        tried.add(`${person}/${exercise.id}`);
        try {
          await drawIcon(db, person, exercise);
        } catch (error) {
          console.error(`Drawing an icon for ${person}'s ${exercise.name} failed:`, error);
        }
      }
    })
    .catch((error) => console.error(`Finding ${person}'s exercises without icons failed:`, error));
}

type Exercise = { id: number; name: string };

/** Shown exercises without an icon image whose glyph names no icon. */
export function missingIcons(db: DatabaseSync) {
  const names = new Set(allIcons(iconsDir(db)).map((icon) => icon.name));
  const exercises = db
    .prepare(
      `SELECT id, name, glyph FROM exercises WHERE NOT hidden AND NOT EXISTS
        (SELECT 1 FROM exercise_images WHERE exercise_id = exercises.id AND kind = 'icon')`,
    )
    .all() as (Exercise & { glyph: string | null })[];
  return exercises.filter(({ glyph }) => !glyph || !names.has(glyph));
}

/** Has the chat give the exercise an icon, in a conversation of its own that no one reads. */
export async function drawIcon(db: DatabaseSync, person: string, { id, name }: Exercise) {
  const dir = join(tmpdir(), "health-metrics-icons", person);
  mkdirSync(dir, { recursive: true });
  const request = `Exercise ${id}, ${name}, needs an icon. No one reads this conversation, so instead of replying, give the exercise an icon: use one that fits, or draw one, and set its glyph.`;
  for await (const message of query({
    prompt: request,
    options: { ...options(db, dir), effort: "max", includePartialMessages: false },
  })) {
    if (message.type === "result" && message.is_error) throw new Error(message.subtype);
  }
  const row = db.prepare("SELECT glyph FROM exercises WHERE id = ?").get(id);
  console.log(`${person}'s ${name} has the icon ${row?.glyph ?? "none"}.`);
}

async function* prompt(
  db: DatabaseSync,
  { id, text, photos }: UserMessage,
): AsyncGenerator<SDKUserMessage> {
  type Blocks = Exclude<Extract<SDKUserMessage["message"], { role: "user" }>["content"], string>;
  const content: Blocks = [];
  for (const photoId of photos) {
    const photo = getChatPhoto(db, photoId);
    if (!photo) continue;
    content.push(
      { type: "text", text: photoNote(photoId) },
      {
        type: "image",
        source: {
          type: "base64",
          media_type: photo.contentType as ImageType,
          data: Buffer.from(photo.image).toString("base64"),
        },
      },
    );
  }
  if (text) content.push({ type: "text", text });
  yield {
    type: "user",
    uuid: id as UUID,
    message: { role: "user", content },
    parent_tool_use_id: null,
  };
}

export function options(db: DatabaseSync, dir: string): Options {
  return {
    model: "claude-opus-5-6",
    cwd: dir,
    // Rendered for each reply, so instruction changes apply to conversations already going.
    systemPrompt: { type: "custom", prompt: instructions(db), snapshot: false },
    // None of the settings, instructions, or plugins of the account's own Claude Code.
    settingSources: [],
    tools: ["WebSearch", "WebFetch", "Read", "Grep", "Glob"],
    mcpServers: { app: appTools(db) },
    // A Read rule covers Grep and Glob too, and a path starting with // is absolute.
    allowedTools: [
      "mcp__app__sql",
      "mcp__app__photo",
      "mcp__app__icons",
      "mcp__app__render",
      "mcp__app__save_icon",
      "WebSearch",
      "WebFetch",
      `Read(/${CODE}**)`,
    ],
    disallowedTools: [`Read(/${CODE}node_modules/**)`],
    permissionMode: "dontAsk",
    includePartialMessages: true,
    maxTurns: 50,
  };
}

// The chat's instructions, which end with the database's current schema, read from SQLite itself
// so it's always up to date, the functions the app adds to SQL, where its code is, today's date,
// and the user's memories.
export function instructions(db: DatabaseSync, today = localDay()) {
  const schema = db
    .prepare(
      "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY rowid",
    )
    .all()
    .map(({ sql }) => `${sql};`)
    .join("\n\n");
  const rules = INSTRUCTIONS.map((file) => readFileSync(file, "utf8").trim()).join("\n\n");
  const functions = SQL_FUNCTIONS.map(
    (f) => `- \`${f.name}(${f.args.join(", ")})\`: ${f.description}`,
  ).join("\n");
  const weekday = new Date(`${today}T12:00:00`).toLocaleDateString("en-US", { weekday: "long" });
  return [
    rules,
    "## Schema",
    schema,
    "## SQL Functions",
    "The app adds these to SQL, for the calculations behind its screens.",
    functions,
    "## Code",
    `The app's code is in \`${CODE}\`.`,
    "## Today",
    `${weekday}, ${today}.`,
    "## Memories",
    "What you know about the user, from `memories`. A memory with a `day` starts with that date and how long ago or until it is.",
    memoryList(db, today),
  ].join("\n\n");
}

function appTools(db: DatabaseSync) {
  return createSdkMcpServer({
    name: "app",
    tools: [
      tool(
        "sql",
        "Runs SQL on the app's SQLite database. Returns each statement's rows, or for a statement without rows, how many rows it changed. A call's statements run in one transaction, so leave out BEGIN and COMMIT.",
        { sql: z.string() },
        async ({ sql }) => {
          try {
            return textResult(JSON.stringify(runSql(db, sql), blobSizes));
          } catch (error) {
            return { ...textResult((error as Error).message), isError: true };
          }
        },
      ),
      tool(
        "photo",
        "Shows the photo of an exercise's machine.",
        { exercise_id: z.int() },
        async ({ exercise_id }) => {
          const photo = getImage(db, exercise_id, "photo");
          if (!photo) return { ...textResult("That exercise has no photo."), isError: true };
          const data = Buffer.from(photo.image).toString("base64");
          return { content: [{ type: "image", data, mimeType: photo.contentType }] };
        },
      ),
      tool(
        "icons",
        "Shows the rules for drawing icons, every icon's markup, and all of them at real size. Call it before drawing or changing an icon. It and render give everything needed to draw, so there's no need to read the app's code.",
        {},
        async () => {
          const icons = examples(iconsDir(db));
          const list = icons.map(({ name, markup }) => `- ${name}: \`${markup}\``).join("\n");
          const rules = readFileSync(RULES, "utf8").trim();
          const text = `${rules}\n\n## Current Icons\n\nIn the image's order, ten to a row.\n\n${list}`;
          return { content: [{ type: "text", text }, pngResult(sheet(icons))] };
        },
      ),
      tool(
        "render",
        "Renders drafts of icons, each the markup inside an icon's stroke group. Shows them at real size after every current icon, and then each enlarged on the 24-unit grid. Gives each one's visual center and extent.",
        { drafts: z.array(z.string()).min(1) },
        async ({ drafts }) => {
          try {
            const png = sheet(examples(iconsDir(db)), drafts);
            const text = drafts.map((draft, i) => `Draft ${i + 1}: ${measure(draft)}`).join("\n");
            return { content: [pngResult(png), { type: "text", text }] };
          } catch (error) {
            return { ...textResult((error as Error).message), isError: true };
          }
        },
      ),
      tool(
        "save_icon",
        "Saves an icon's markup under a name, replacing any icon of that name. Set an exercise's glyph to the name to use it.",
        { name: z.string(), markup: z.string() },
        async ({ name, markup }) => {
          const dir = iconsDir(db);
          if (!dir) return { ...textResult("There's no icons folder."), isError: true };
          try {
            saveIcon(dir, name, markup);
            return textResult(`Saved ${name}.`);
          } catch (error) {
            return { ...textResult((error as Error).message), isError: true };
          }
        },
      ),
    ],
  });
}

function pngResult(png: Buffer) {
  return { type: "image" as const, data: png.toString("base64"), mimeType: "image/png" };
}

function textResult(text: string) {
  const cut = text.length > MAX_RESULT;
  return {
    content: [
      {
        type: "text" as const,
        text: cut ? `${text.slice(0, MAX_RESULT)}\n[Cut off. Narrow the query.]` : text,
      },
    ],
  };
}

// What the chat shows while each tool runs.
const TOOL_STATUS: Record<string, string> = {
  mcp__app__photo: "Looking at a photo",
  mcp__app__icons: "Looking at icons",
  mcp__app__render: "Drawing an icon",
  mcp__app__save_icon: "Saving an icon",
  WebSearch: "Searching the web",
  WebFetch: "Reading a page",
  Read: "Reading the app's code",
  Grep: "Searching the app's code",
  Glob: "Searching the app's code",
};

function toolStatus(name: string, input: unknown) {
  if (name === "mcp__app__sql") {
    const { sql } = input as { sql: string };
    if (/^\s*(select|with)\b/i.test(sql)) return "Looking at your data";
    return /\bmemories\b/i.test(sql) ? "Updating memories" : "Changing your data";
  }
  return TOOL_STATUS[name] ?? "Working";
}

/**
 * Turns the SDK's messages for one reply into the chat's events, joining its blocks of text a
 * paragraph apart and leaving out messages from within a tool call.
 */
export function replyEvents() {
  let wrote = false;
  return function* (message: SDKMessage): Generator<AgentEvent> {
    if ("parent_tool_use_id" in message && message.parent_tool_use_id) return;
    if (message.type === "stream_event") {
      const { event } = message;
      if (event.type === "content_block_start" && event.content_block.type === "thinking") {
        yield { type: "status", status: "Thinking" };
      } else if (event.type === "content_block_start" && event.content_block.type === "text") {
        yield { type: "status", status: "" };
        if (wrote) yield { type: "text", text: "\n\n" };
      } else if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
        wrote = true;
        yield { type: "text", text: event.delta.text };
      }
    } else if (message.type === "assistant") {
      for (const block of message.message.content) {
        if (block.type === "tool_use")
          yield { type: "status", status: toolStatus(block.name, block.input) };
      }
    } else if (message.type === "result" && message.is_error) {
      throw new Error(
        message.subtype === "success"
          ? message.result
          : message.errors.join(" ") || `The reply stopped early (${message.subtype}).`,
      );
    }
  };
}

type Content = string | { type: string; text?: string }[];

/** A session as the chat shows it: the user's messages and photos, and each reply's text. */
export function chatMessages(history: SessionMessage[]): ChatMessage[] {
  const messages: ChatMessage[] = [];
  for (const { type, uuid, message } of history) {
    if (type === "system") continue;
    const { content } = message as { content: Content };
    const texts =
      typeof content === "string"
        ? [content]
        : content.filter((block) => block.type === "text").map((block) => block.text ?? "");
    const photos: number[] = [];
    const text = texts
      .filter((text) => {
        const note = PHOTO_NOTE.exec(text);
        if (note) photos.push(Number(note[1]));
        return !note;
      })
      .join("\n\n");
    if (!text && !photos.length) continue;
    const last = messages.at(-1);
    if (type === "user") messages.push({ role: type, id: uuid, text, photos });
    else if (last?.role === "assistant") last.text += `\n\n${text}`;
    else messages.push({ role: type, text });
  }
  return messages;
}
