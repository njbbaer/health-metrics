import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { arrive, fillFirstSet, fillStairstepper, go, ready, setDate } from "./helpers.ts";

/** Whether the visible screen's scrolling area is scrolled to `top`. */
function scrolledTo(top: number) {
  const main = [...document.querySelectorAll("main")].find((m) => m.offsetParent);
  return Math.round(main?.scrollTop ?? -1) === top;
}

async function openLatPulldownFromFeed(page: Page) {
  await go(page, "/");
  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  await page.getByRole("link", { name: "Lat Pulldown" }).click();
  await arrive(page, "/entries/new?exercise=1");
}

test("back arrow returns to the previous page", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/new");
});

test("back flashes Save once before leaving unsaved edits", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/new");
  await page.getByRole("link", { name: "Lat Pulldown" }).click();
  await arrive(page, "/entries/new?exercise=1");
  await fillFirstSet(page);
  await page.getByRole("link", { name: "Back" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toHaveClass(/animate-flash/);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/new");
});

test("an edit after Save flashes holds the next back again", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await fillFirstSet(page);
  await page.getByText("+ Note").click();
  const back = page.getByRole("link", { name: "Back" });
  const save = page.getByRole("button", { name: "Save" });
  for (const edit of [
    () => page.getByLabel("Set 1 reps", { exact: true }).fill("9"),
    () => page.locator("main textarea").fill("Felt strong"),
    () => setDate(page, 1),
  ]) {
    await back.click();
    await expect(save).toHaveClass(/animate-flash/);
    await edit();
    await expect(save).not.toHaveClass(/animate-flash/);
  }
  await expect(page).toHaveURL(/\/entries\/new\?exercise=1$/);
});

test("the browser's back flashes Save too", async ({ page }) => {
  await go(page, "/");
  await page.locator("main section").nth(1).getByText("Lat Pulldown").click();
  await arrive(page, "/entries/10");
  await page.getByLabel("Set 1 reps", { exact: true }).fill("99");
  // The page stops this back, so Playwright would wait for it forever.
  void page.goBack().catch(() => {});
  await expect(page.getByRole("button", { name: "Save" })).toHaveClass(/animate-flash/);
  await expect(page).toHaveURL(/\/entries\/10$/);
  await page.goBack();
  await arrive(page, "/");
});

/** Marks the page, and stamps the server's replies with a new version, as a deploy's restart does. */
async function deploy(page: Page) {
  await page.evaluate(() => Object.assign(window, { oldPage: true }));
  await page.route("**/api/**", async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, headers: { ...response.headers(), "app-version": "new" } });
  });
}

test("after a deploy, coming back to the app loads the page fresh, keeping a form's edits", async ({
  page,
}) => {
  await openLatPulldownFromFeed(page);
  await fillFirstSet(page);
  await deploy(page);
  const reloaded = page.waitForEvent("load");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
  await reloaded;
  await ready(page);
  expect(await page.evaluate(() => "oldPage" in window)).toBe(false);
  await expect(page.getByLabel("Set 1 lb", { exact: true })).toHaveValue("100");
});

test("after a deploy, changing screens loads the page fresh", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await deploy(page);
  await fillFirstSet(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await ready(page);
  expect(await page.evaluate(() => "oldPage" in window)).toBe(false);
});

test("back after save leaves the app", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await fillFirstSet(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.goBack();
  await page.waitForURL("about:blank");
});

test("history does not pile up", async ({ page }) => {
  await openLatPulldownFromFeed(page);
  await fillFirstSet(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  await page.getByRole("link", { name: "Stairstepper" }).click();
  await arrive(page, "/cardio/new?machine=stairstepper");
  await fillStairstepper(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const pages = await page.evaluate<string[]>(
    `navigation.entries()
      .slice(0, navigation.currentEntry.index + 1)
      .map((e) => new URL(e.url).pathname)`,
  );
  expect(pages.filter((path) => path === "/")).toHaveLength(1);
});

test("scroll position is restored", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 700 });
  await go(page, "/");
  await page.evaluate(() => {
    const main = [...document.querySelectorAll("main")].find((m) => m.offsetParent);
    if (main) main.scrollTop = 700;
  });
  await page.waitForFunction(scrolledTo, 700);

  await page.locator("main:visible a").nth(8).click();
  await page.waitForURL((url) => url.pathname !== "/");
  await page.goBack();
  await ready(page);
  await page.waitForFunction(scrolledTo, 700);

  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  await page.waitForFunction(scrolledTo, 0);

  await page.getByRole("link", { name: "Seated Cable Row" }).click();
  await arrive(page, /^\/entries\/new\?exercise=\d+$/);
  await fillFirstSet(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.waitForFunction(scrolledTo, 700);
});

test("Last time box opens that entry", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  const last = page.getByRole("link", { name: /^Last time/ });
  const href = await last.getAttribute("href");
  expect(href).toMatch(/^\/entries\/\d+$/);
  await last.click();
  await arrive(page, href ?? "");
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/entries/new?exercise=1");
});

test("unsaved edits survive a detour", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  const weight = page.getByLabel("Set 1 lb", { exact: true });
  await page.getByRole("button", { name: "+", exact: true }).first().click();
  await page.getByRole("button", { name: "+ Add set" }).click();
  await expect(weight).toHaveValue("5");
  await page.getByRole("link", { name: /^Last time/ }).click();
  await arrive(page, /^\/entries\/\d+$/);
  await page.getByRole("link", { name: "Back" }).click();
  await arrive(page, "/entries/new?exercise=1");
  await expect(weight).toHaveValue("5");
  await expect(page.getByRole("button", { name: "Remove set" })).toHaveCount(2);
});

test("unsaved edits survive a reload", async ({ page }) => {
  await go(page, "/cardio/new?machine=stairstepper");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  await page.getByLabel("Interval 2 minutes").fill("20");
  await page.reload();
  await ready(page);
  await expect(page.getByLabel("Interval 2 minutes")).toHaveValue("20");
});

test("a saved form starts fresh when revisited", async ({ page }) => {
  await go(page, "/");
  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  await page.getByRole("link", { name: "Weigh-in" }).click();
  await arrive(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("180");
  await page.getByText("+ Note").click();
  await page.locator("main textarea").fill("After coffee");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.goForward();
  await arrive(page, "/new");
  await page.goForward();
  await arrive(page, "/weigh-ins/new");
  await expect(page.locator("main textarea")).toHaveValue("");
});

test("a deleted entry shows the feed", async ({ page }) => {
  await go(page, "/");
  await page.locator("main section").nth(1).getByText("Lat Pulldown").click();
  await arrive(page, "/entries/10");
  await page.getByRole("button", { name: "Delete entry" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await arrive(page, "/");
  await page.goForward();
  await arrive(page, "/");
  await expect(page.getByRole("link", { name: "Add" })).toBeVisible();
});

test("unknown IDs show the feed", async ({ page }) => {
  for (const path of [
    "/entries/999",
    "/entries/new?exercise=999",
    "/cardio/999",
    "/cardio/new",
    "/cardio/new?machine=rowing",
    "/weigh-ins/999",
  ]) {
    await go(page, path);
    await arrive(page, "/");
    await expect(page.getByRole("link", { name: "Add" })).toBeVisible();
  }
});
