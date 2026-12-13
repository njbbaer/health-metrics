import { fileURLToPath } from "node:url";
import type { SDKMessage, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { expect, test } from "@playwright/test";
import {
  type AgentEvent,
  chatMessages,
  instructions,
  options,
  replyEvents,
} from "../server/agent.ts";
import { openDb } from "../server/db.ts";

const stream = (event: object) => ({ type: "stream_event", event }) as SDKMessage;
const start = (type: string) => stream({ type: "content_block_start", content_block: { type } });
const write = (text: string) =>
  stream({ type: "content_block_delta", delta: { type: "text_delta", text } });
const use = (name: string, input: object) =>
  ({ type: "assistant", message: { content: [{ type: "tool_use", name, input }] } }) as SDKMessage;

test("a reply's text and steps become the chat's events", () => {
  const events = replyEvents();
  const all = (messages: SDKMessage[]) => messages.flatMap((m): AgentEvent[] => [...events(m)]);
  expect(
    all([
      start("thinking"),
      start("text"),
      write("Let me "),
      write("look."),
      use("mcp__app__sql", { sql: "  select * from entries" }),
      use("mcp__app__sql", { sql: "UPDATE entries SET notes = ''" }),
      use("WebSearch", { query: "Pelland 2025" }),
      start("text"),
      { ...write("Summary of the page"), parent_tool_use_id: "toolu_1" } as SDKMessage,
      write("Done."),
    ]),
  ).toEqual([
    { type: "status", status: "Thinking" },
    { type: "status", status: "" },
    { type: "text", text: "Let me " },
    { type: "text", text: "look." },
    { type: "status", status: "Looking at your data" },
    { type: "status", status: "Changing your data" },
    { type: "status", status: "Searching the web" },
    { type: "status", status: "" },
    { type: "text", text: "\n\n" },
    { type: "text", text: "Done." },
  ]);
  const failed = { type: "result", subtype: "success", is_error: true, result: "Not logged in" };
  expect(() => [...events(failed as SDKMessage)]).toThrow("Not logged in");
});

test("a session shows as the user's messages and the text of each reply", () => {
  let uuid = 0;
  const message = (type: "user" | "assistant", content: unknown) =>
    ({ type, uuid: String(++uuid), message: { role: type, content } }) as SessionMessage;
  expect(
    chatMessages([
      message("user", [{ type: "text", text: "How many sets?" }]),
      message("assistant", [{ type: "thinking", thinking: "" }]),
      message("assistant", [{ type: "text", text: "Let me look." }]),
      message("assistant", [{ type: "tool_use", name: "mcp__app__sql", input: {} }]),
      message("user", [{ type: "tool_result", content: "[]" }]),
      message("assistant", [{ type: "text", text: "Three." }]),
      message("user", "Thanks"),
      message("user", [
        { type: "text", text: "[Photo 3]" },
        { type: "image" },
        { type: "text", text: "[Photo 4]" },
        { type: "image" },
        { type: "text", text: "What is this?" },
      ]),
      message("user", [{ type: "text", text: "[Photo 5]" }, { type: "image" }]),
    ]),
  ).toEqual([
    { role: "user", id: "1", text: "How many sets?", photos: [] },
    { role: "assistant", text: "Let me look.\n\nThree." },
    { role: "user", id: "7", text: "Thanks", photos: [] },
    { role: "user", id: "8", text: "What is this?", photos: [3, 4] },
    { role: "user", id: "9", text: "", photos: [5] },
  ]);
});

test("the chat's instructions end with the schema, the SQL functions, and where the code is", () => {
  const text = instructions(openDb(":memory:"));
  expect(text).toContain("CREATE TABLE weight_targets");
  expect(text).toMatch(/## SQL Functions[\s\S]*- `weight_trend\(day\)`: The weight trend/);
  expect(text).toContain(
    `The app's code is in \`${fileURLToPath(new URL("..", import.meta.url))}\`.`,
  );
});

test("the chat can read the app's code outside node_modules, and no other files", () => {
  const code = fileURLToPath(new URL("..", import.meta.url));
  const { permissionMode, tools, allowedTools, disallowedTools } = options(openDb(":memory:"));
  // Anything not allowed is denied, and a Read rule also covers Grep and Glob.
  expect(permissionMode).toBe("dontAsk");
  expect(tools).toEqual(["WebSearch", "WebFetch", "Read", "Grep", "Glob"]);
  expect(allowedTools?.filter((rule) => /^(Read|Grep|Glob)\b/.test(rule))).toEqual([
    `Read(/${code}**)`,
  ]);
  expect(disallowedTools).toEqual([`Read(/${code}node_modules/**)`]);
});
