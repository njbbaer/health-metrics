import type { Page } from "@playwright/test";
import { createApp } from "../app.ts";
import { openDb } from "../db.ts";
import { fakeAgent } from "./fake-agent.ts";
import { expect, test } from "./fixtures.ts";
import { arrive, go, ready } from "./helpers.ts";

/** The conversation on screen, as the text of each message. */
function messages(page: Page) {
  return page.locator("main:visible p:visible");
}

async function send(page: Page, text: string) {
  await page.getByLabel("Message").fill(text);
  await page.getByRole("button", { name: "Send" }).click();
}

test("the chat replies, and the conversation is still there later", async ({ page }) => {
  await go(page, "/");
  await page.getByRole("link", { name: "Chat" }).click();
  await arrive(page, "/chat");
  await send(page, "How was my last bench?");
  await expect(messages(page)).toHaveText([
    "How was my last bench?",
    "You said: How was my last bench?",
  ]);
  await expect(page.getByLabel("Message")).toHaveValue("");
  await page.reload();
  await ready(page);
  await expect(messages(page)).toHaveText([
    "How was my last bench?",
    "You said: How was my last bench?",
  ]);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/");
});

test("a reply's text comes in as it's written, after what it's doing", async ({ page, agent }) => {
  let finish = () => {};
  agent.replies.push(async function* () {
    yield { type: "status", status: "Searching the web" };
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    yield { type: "status", status: "" };
    yield { type: "text", text: "Three sets " };
    yield { type: "text", text: "of eight." };
  });
  await go(page, "/chat");
  await send(page, "Find research");
  await expect(page.getByText("Searching the web")).toBeVisible();
  await expect(page.getByRole("button", { name: "New chat" })).toBeDisabled();
  finish();
  await expect(messages(page)).toHaveText(["Find research", "Three sets of eight."]);
  await expect(page.getByText("Searching the web")).toBeHidden();
});

test("a reply goes on while the chat is closed", async ({ page, agent }) => {
  let finish = () => {};
  agent.replies.push(async function* () {
    yield { type: "status", status: "Searching the web" };
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
    yield { type: "text", text: "Found it." };
  });
  await go(page, "/chat");
  await send(page, "Find research");
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/");
  await page.getByRole("link", { name: "Chat" }).click();
  await expect(page.getByText("Searching the web")).toBeVisible();
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  finish();
  await expect(messages(page)).toHaveText(["Find research", "Found it."]);
});

test("stopping a reply keeps what it wrote", async ({ page, agent }) => {
  agent.replies.push(async function* (_text, signal) {
    yield { type: "text", text: "Looking into it" };
    await new Promise((resolve) => signal.addEventListener("abort", resolve));
  });
  await go(page, "/chat");
  await send(page, "Find research");
  await expect(messages(page)).toHaveText(["Find research", "Looking into it"]);
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
  await expect(messages(page)).toHaveText(["Find research", "Looking into it"]);
});

test("a failed reply says why", async ({ page, agent }) => {
  agent.replies.push(async function* () {
    yield { type: "status", status: "Thinking" };
    throw new Error("Not logged in");
  });
  await go(page, "/chat");
  await send(page, "Hi");
  await expect(page.getByRole("alert")).toHaveText("Couldn't finish the reply. Not logged in");
  await expect(messages(page)).toHaveText(["Hi"]);
  await send(page, "Hi again");
  await expect(page.getByRole("alert")).toBeHidden();
});

test("a new chat starts over", async ({ page, agent }) => {
  agent.conversation.push({ role: "user", text: "Hi" }, { role: "assistant", text: "Hello" });
  await go(page, "/chat");
  await expect(messages(page)).toHaveText(["Hi", "Hello"]);
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(messages(page)).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Health Metrics" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New chat" })).toBeHidden();
  await send(page, "Hi again");
  await expect(page.getByRole("img", { name: "Health Metrics" })).toBeHidden();
});

test("the feed shows what a reply changed", async ({ page, agent, db }) => {
  agent.replies.push(async function* () {
    db.prepare("UPDATE entries SET notes = 'Elbow felt fine' WHERE id = 10").run();
    yield { type: "text", text: "Changed the note." };
  });
  await go(page, "/");
  await expect(page.getByText("Left elbow felt off")).toBeVisible();
  await page.getByRole("link", { name: "Chat" }).click();
  await arrive(page, "/chat");
  await send(page, "My elbow felt fine");
  await expect(messages(page)).toHaveText(["My elbow felt fine", "Changed the note."]);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/");
  await expect(page.getByText("Elbow felt fine")).toBeVisible();
});

test("a message needs text, and waits for the reply before it", async () => {
  const agent = fakeAgent();
  let finish = () => {};
  agent.replies.push(async function* () {
    await new Promise<void>((resolve) => {
      finish = resolve;
    });
  });
  const app = createApp(openDb(":memory:"), agent);
  const post = (text: string) =>
    app.request("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ text }),
    });
  expect((await post("  ")).status).toBe(400);
  expect((await post("First")).status).toBe(204);
  expect((await post("Second")).status).toBe(409);
  expect((await app.request("/api/chat", { method: "DELETE" })).status).toBe(409);
  finish();
  await expect.poll(async () => (await post("Second")).status).toBe(204);
});
