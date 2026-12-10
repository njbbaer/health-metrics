import type { SDKMessage, SessionMessage } from "@anthropic-ai/claude-agent-sdk";
import { expect, test } from "@playwright/test";
import { type AgentEvent, chatMessages, replyEvents, runSql } from "../agent.ts";
import { openDb } from "../db.ts";

test("SQL runs each statement in one transaction and gives what each returned", () => {
  const db = openDb(":memory:");
  expect(
    runSql(
      db,
      `-- A new exercise
      INSERT INTO exercises (name, kind) VALUES ('Curl; seated', 'weighted');
      SELECT name, kind FROM exercises; -- and what's there now
      `,
    ),
  ).toEqual([{ changes: 1 }, [{ name: "Curl; seated", kind: "weighted" }]]);
  expect(() =>
    runSql(db, "INSERT INTO exercises (name, kind) VALUES ('Row', 'weighted'); SELEC 1"),
  ).toThrow(/syntax error/);
  expect(() =>
    runSql(db, "INSERT INTO entries (exercise_id, day) VALUES (99, '2026-12-01')"),
  ).toThrow(/FOREIGN KEY/);
  expect(runSql(db, "SELECT name FROM exercises")).toEqual([[{ name: "Curl; seated" }]]);
});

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
