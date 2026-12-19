import type { Page } from "@playwright/test";
import { createApp } from "../server/app.ts";
import { openDb } from "../server/db.ts";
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

test("a quiet stream is replaced, and the new one has what it missed", async ({ page }) => {
  // A held stream says nothing, like a dropped connection the browser hasn't noticed.
  let hold = true;
  await page.route("**/api/chat", (route) => {
    if (!(hold && route.request().method() === "GET")) return route.continue();
  });
  await page.clock.install();
  await go(page, "/chat");
  await send(page, "Are you there?");
  await expect(page.getByLabel("Message")).toHaveValue("");
  await expect(messages(page)).toHaveCount(0);
  const warning = page.getByRole("img", { name: "Not connected" });
  await expect(warning).toBeHidden();
  await page.clock.fastForward(10_000);
  await expect(warning).toBeVisible();
  hold = false;
  await page.clock.fastForward(10_000);
  await expect(messages(page)).toHaveText(["Are you there?", "You said: Are you there?"]);
  await expect(warning).toBeHidden();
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

test("a reply's Markdown is formatted, but not its HTML or images", async ({ page, agent }) => {
  agent.replies.push(async function* () {
    yield {
      type: "text",
      text: [
        "Two options:",
        "",
        "- **Squat** for quads",
        "- Hip thrust for glutes",
        "",
        '<img src="/x"> ![chart](https://example.com/c.png) [run](javascript:alert(1)) [paper](https://example.com/p)',
      ].join("\n"),
    };
  });
  await go(page, "/chat");
  await send(page, "Leg day?");
  await expect(page.getByRole("listitem")).toHaveText(["Squat for quads", "Hip thrust for glutes"]);
  await expect(page.locator("main:visible strong")).toHaveText("Squat");
  await expect(messages(page).last()).toHaveText('<img src="/x"> chart run paper');
  await expect(page.locator("main:visible img")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "run" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "paper" })).toHaveAttribute("target", "_blank");
});

test("a reply is followed only while the chat is scrolled to its end", async ({ page, agent }) => {
  const chunks = [1, 2, 3].map(() => Promise.withResolvers<string>());
  agent.replies.push(async function* () {
    for (const chunk of chunks) yield { type: "text", text: await chunk.promise };
  });
  const log = page.locator("main:visible");
  const fromEnd = () => log.evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  const scrollBy = (dy: number) =>
    log.evaluate(
      (el, dy) =>
        new Promise((resolve) => {
          el.addEventListener("scroll", resolve, { once: true });
          el.scrollBy(0, dy);
        }),
      dy,
    );
  const write = async (i: number, word: string) => {
    chunks[i].resolve(`${word} `.repeat(400));
    await expect(messages(page).last()).toContainText(word);
  };
  await go(page, "/chat");
  await send(page, "Tell me everything");
  await write(0, "one");
  await expect.poll(fromEnd).toBeLessThan(4);
  await scrollBy(-20);
  const top = await log.evaluate((el) => el.scrollTop);
  await write(1, "two");
  expect(await log.evaluate((el) => el.scrollTop)).toBe(top);
  await scrollBy(10_000);
  await write(2, "three");
  await expect.poll(fromEnd).toBeLessThan(4);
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

// A 1×1 PNG.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

test("photos go with a message", async ({ page, agent }) => {
  let photos: number[] = [];
  agent.replies.push(async function* (message) {
    photos = message.photos;
    yield { type: "text", text: "Nice machine." };
  });
  await go(page, "/chat");
  const photo = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });
  await page.locator("input[type=file]").setInputFiles([photo("a.png"), photo("b.png")]);
  await expect(page.getByRole("img", { name: "Photo to send" })).toHaveCount(2);
  await page.getByRole("button", { name: "Remove photo" }).first().click();
  await expect(page.getByRole("img", { name: "Photo to send" })).toHaveCount(1);
  await page.getByRole("button", { name: "Send" }).click();
  await expect(messages(page)).toHaveText(["Nice machine."]);
  expect(photos).toEqual([1]);
  await expect(page.getByRole("img", { name: "Photo to send" })).toHaveCount(0);
  await page.reload();
  await ready(page);
  const sent = page.getByRole("img", { name: "Photo", exact: true });
  await expect(sent).toHaveAttribute("src", "/api/chat/photos/1");
  await expect.poll(() => sent.evaluate((img: HTMLImageElement) => img.naturalWidth)).toBe(1);
  await sent.click({ button: "right" });
  await expect(sent).toBeHidden();
  await expect(page.getByRole("img", { name: "Photo to send" })).toHaveCount(1);
});

test("your last message can be taken back, edited, and sent again", async ({ page, agent }) => {
  await go(page, "/chat");
  await send(page, "Log bench");
  await send(page, "Hw many sets?");
  await expect(messages(page)).toHaveText([
    "Log bench",
    "You said: Log bench",
    "Hw many sets?",
    "You said: Hw many sets?",
  ]);
  // Only the last message can be taken back.
  await messages(page).first().click({ button: "right" });
  await messages(page).nth(2).click({ button: "right" });
  await expect(messages(page)).toHaveText(["Log bench", "You said: Log bench"]);
  await expect(page.getByLabel("Message")).toHaveValue("Hw many sets?");
  await send(page, "How many sets?");
  await expect(messages(page)).toHaveText([
    "Log bench",
    "You said: Log bench",
    "How many sets?",
    "You said: How many sets?",
  ]);
  expect(agent.conversation.map(({ text }) => text)).toEqual([
    "Log bench",
    "You said: Log bench",
    "How many sets?",
    "You said: How many sets?",
  ]);
});

test.describe("with a mouse", () => {
  test.use({ hasTouch: false });

  test("a right-click on selected text in your last message is left to the browser", async ({
    page,
  }) => {
    await go(page, "/chat");
    await send(page, "Hw many sets?");
    const sent = messages(page).first();
    await expect(messages(page)).toHaveCount(2);
    await sent.selectText();
    await sent.click({ button: "right" });
    await sent.click();
    await sent.click({ button: "right" });
    await expect(messages(page)).toHaveCount(0);
    await expect(page.getByLabel("Message")).toHaveValue("Hw many sets?");
  });
});

test("taking back a message stops the reply to it", async ({ page, agent }) => {
  agent.replies.push(async function* (_message, signal) {
    yield { type: "text", text: "Looking into it" };
    await new Promise((resolve) => signal.addEventListener("abort", resolve));
  });
  await go(page, "/chat");
  await send(page, "Find research");
  await expect(messages(page)).toHaveText(["Find research", "Looking into it"]);
  await messages(page).first().click({ button: "right" });
  await expect(messages(page)).toHaveCount(0);
  await expect(page.getByLabel("Message")).toHaveValue("Find research");
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("with a mouse, Enter sends and Shift+Enter starts a new line", async ({
  browser,
  serverURL,
}) => {
  // The tests' browser is set up like a phone, with touch, so this one has a mouse instead.
  const desktop = await browser.newContext({ baseURL: serverURL, hasTouch: false });
  const page = await desktop.newPage();
  await go(page, "/chat");
  const box = page.getByLabel("Message");
  // An empty message isn't sent, and the Enter doesn't start a line either.
  await box.press("Enter");
  await expect(box).toHaveValue("");
  await box.fill("Two sets");
  await box.press("Shift+Enter");
  await box.pressSequentially("of ten");
  await expect(box).toHaveValue("Two sets\nof ten");
  await box.press("Enter");
  await expect(messages(page).first()).toHaveText("Two sets\nof ten");
  await expect(box).toHaveValue("");
  await desktop.close();
});

test("on a phone, Enter starts a new line", async ({ page }) => {
  await go(page, "/chat");
  const box = page.getByLabel("Message");
  await box.fill("Two sets");
  await box.press("Enter");
  await expect(box).toHaveValue("Two sets\n");
  await expect(messages(page)).toHaveCount(0);
});

test("a failed take-back doesn't leave a screen that connected meanwhile waiting", async ({
  page,
  agent,
}) => {
  const started = Promise.withResolvers<void>();
  const failed = Promise.withResolvers<void>();
  agent.takeBack = () => {
    started.resolve();
    return failed.promise;
  };
  await go(page, "/chat");
  await send(page, "Hi");
  await expect(messages(page)).toHaveText(["Hi", "You said: Hi"]);
  await messages(page).first().click({ button: "right" });
  await started.promise;
  await page.reload();
  await ready(page);
  await expect(page.getByRole("button", { name: "Stop" })).toBeVisible();
  failed.reject(new Error("Couldn't fork the session"));
  await expect(page.getByRole("button", { name: "Send" })).toBeVisible();
});

test("a new chat starts over", async ({ page, agent }) => {
  agent.conversation.push(
    { role: "user", id: "1", text: "Hi", photos: [] },
    { role: "assistant", text: "Hello" },
  );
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

test("the feed shows what a reply changes, even after you leave the chat", async ({
  page,
  agent,
  db,
}) => {
  const note = (text: string) => db.prepare("UPDATE entries SET notes = ? WHERE id = 10").run(text);
  const { promise: finished, resolve: finish } = Promise.withResolvers<void>();
  agent.replies.push(async function* () {
    note("Elbow felt fine");
    yield { type: "status", status: "Changing your data" };
    await finished;
    note("Elbow felt great");
    yield { type: "text", text: "Changed the note." };
  });
  await go(page, "/chat");
  await send(page, "My elbow felt fine");
  await expect(page.getByText("Changing your data")).toBeVisible();
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/");
  await expect(page.getByText("Elbow felt fine")).toBeVisible();
  finish();
  await expect(page.getByText("Elbow felt great")).toBeVisible();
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
  const post = (text: string, photo?: Blob) => {
    const body = new FormData();
    body.append("text", text);
    if (photo) body.append("photo", photo);
    return app.request("/api/chat", { method: "POST", body });
  };
  expect((await app.request("/api/chat/take-back", { method: "POST" })).status).toBe(409);
  expect((await post("  ")).status).toBe(400);
  expect((await app.request("/api/chat", { method: "POST", body: "{}" })).status).toBe(400);
  expect((await post("Hi", new Blob(["<svg/>"], { type: "image/svg+xml" }))).status).toBe(400);
  expect((await post("First")).status).toBe(204);
  expect((await post("Second")).status).toBe(409);
  expect((await app.request("/api/chat", { method: "DELETE" })).status).toBe(409);
  finish();
  await expect.poll(async () => (await post("Second")).status).toBe(204);
});
