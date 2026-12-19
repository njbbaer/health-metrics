import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import {
  arrive,
  fillFirstSet,
  fillStairstepper,
  go,
  ready,
  setDate,
  todaySection,
} from "./helpers.ts";

test("log an entry one set at a time", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  await expect(page.getByRole("button", { name: "Remove set" })).toHaveCount(1);
  const weight = page.getByLabel("Set 1 lb", { exact: true });
  await expect(weight).toHaveValue("");
  await weight.fill("150");
  await page.getByLabel("Set 1 reps", { exact: true }).fill("10");
  await page.getByRole("button", { name: "+ Add set" }).click();
  await page.getByLabel("Set 2 reps", { exact: true }).fill("9");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const today = todaySection(page);
  await expect(today).toContainText("Lat Pulldown");
  await expect(today.getByText("150×10", { exact: true })).toHaveCount(1);
  await expect(today.getByText("150×9", { exact: true })).toHaveCount(1);
});

/** The names on the add screen, in order, once it shows. Each row's name is its first line. */
async function addNames(page: Page) {
  const rows = page.locator("main:visible .list-row");
  await rows.first().waitFor();
  return (await rows.allInnerTexts()).map((text) => text.split("\n")[0]);
}

// From the seed: Leg Press is the only glutes exercise, and upper chest was last worked 6 days ago.
const RECOMMENDED = [
  "Leg Press",
  "Incline DB Press",
  "Leg Extension",
  "Lat Pulldown",
  "Bicep Curl",
];

test("add lists the exercises that would help most first, and search covers it all", async ({
  page,
}) => {
  await go(page, "/");
  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  const names = await addNames(page);
  expect(names.slice(0, 5)).toEqual(RECOMMENDED);
  // The rest have no muscles, so they go by when they were last done: the plank 4 days ago, and
  // the pull-up 6. Cardio and the weigh-in have their own row.
  expect(names.indexOf("Plank")).toBeLessThan(names.indexOf("Pull-up"));
  expect(names).not.toContain("Treadmill");
  await expect(page.getByRole("link", { name: "Treadmill" })).toContainText("9d ago");
  await expect(page.getByRole("link", { name: "Stairstepper" })).toContainText("2d ago");
  // Pills show the muscles an exercise works most.
  const row = (name: string) => page.locator("main:visible .list-row", { hasText: name });
  await expect(row("Leg Press")).toContainText("Quads");
  await expect(row("Leg Press")).toContainText("Glutes");
  await expect(row("Lat Pulldown")).toContainText("Lats");
  await expect(row("Lat Pulldown")).not.toContainText("Biceps");
  const search = page.getByPlaceholder("Search");
  await search.fill("TREADMILL");
  await expect(page.locator("main:visible .list-row:visible")).toHaveText(["Treadmill 9d ago"]);
  await expect(page.getByRole("link", { name: "Stairstepper" })).toBeHidden();
  await search.fill("");
  await page.getByRole("link", { name: "Treadmill" }).click();
  await arrive(page, "/cardio/new?machine=treadmill");
  await expect(page.getByRole("heading", { name: "Treadmill" })).toBeVisible();
});

test("what's been done today leaves the list until searched for", async ({ page }) => {
  await go(page, "/entries/new?exercise=2");
  await fillFirstSet(page);
  await page.getByRole("button", { name: "+ Add set" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await go(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("182");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.getByRole("link", { name: "Add" }).click();
  await arrive(page, "/new");
  expect(await addNames(page)).not.toContain("Incline DB Press");
  await expect(page.getByRole("link", { name: "Weigh-in" })).toContainText("Today");
  await page.getByPlaceholder("Search").fill("incline");
  const found = page.locator("main:visible .list-row:visible");
  await expect(found).toHaveCount(1);
  await expect(found).toContainText("Incline DB Press");
  await expect(found).toContainText("Today");
});

test("a hidden exercise leaves the add screen and its search, but keeps its history", async ({
  page,
  db,
}) => {
  db.exec("UPDATE exercises SET hidden = 1 WHERE name = 'Bicep Curl'");
  await go(page, "/new");
  expect(await addNames(page)).not.toContain("Bicep Curl");
  await page.getByPlaceholder("Search").fill("curl");
  await expect(page.locator("main:visible .list-row:visible")).toHaveCount(0);
  await go(page, "/");
  await expect(page.getByRole("link", { name: /Bicep Curl/ }).first()).toBeVisible();
});

test("log cardio and a weigh-in", async ({ page }) => {
  await go(page, "/cardio/new?machine=stairstepper");
  await fillStairstepper(page);
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await go(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("182");
  await page.getByRole("button", { name: "−" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const today = todaySection(page);
  await expect(today).toContainText("660 steps");
  await expect(today).toContainText("181.8 lb");
});

test("each day lists what was logged last first", async ({ page }) => {
  for (const path of ["/entries/new?exercise=1", "/weigh-ins/new", "/entries/new?exercise=3"]) {
    await go(page, path);
    if (path.startsWith("/entries/")) await fillFirstSet(page);
    else await page.getByLabel("Weight").fill("180");
    await page.getByRole("button", { name: "Save" }).click();
    await arrive(page, "/");
  }
  const items = todaySection(page).getByRole("link");
  const titles = ["Seated Cable Row", "Weigh-in", "Lat Pulldown"];
  await expect(items).toContainText(titles);
  await page.reload();
  await ready(page);
  await expect(items).toContainText(titles);
});

test("delete an entry", async ({ page }) => {
  await go(page, "/");
  const day = page.locator("main section").nth(1);
  await day.getByText("Lat Pulldown").click();
  await arrive(page, /^\/entries\/\d+$/);
  await page.getByRole("button", { name: "Delete entry" }).click();
  await page.getByRole("button", { name: "Tap again to delete" }).click();
  await arrive(page, "/");
  await expect(page.locator("main section").nth(1)).not.toContainText("Lat Pulldown");
});

test("save shows only when an existing entry changes", async ({ page }) => {
  const save = page.getByRole("button", { name: "Save" });
  await go(page, "/entries/10");
  await expect(page.getByLabel("Set 1 lb", { exact: true })).toHaveValue("150");
  await expect(save).toBeHidden();
  await page.getByRole("button", { name: "+", exact: true }).first().click();
  await expect(save).toBeVisible();
  await page.getByRole("button", { name: "−", exact: true }).first().click();
  await expect(save).toBeHidden();

  await go(page, "/cardio/3");
  await expect(save).toBeHidden();
  await page.getByText("+ Note").click();
  await page.locator("main textarea").fill("Felt easy");
  await expect(save).toBeVisible();

  await go(page, "/weigh-ins/4");
  await expect(save).toBeHidden();
  await setDate(page, 3);
  await expect(save).toBeVisible();
});

test("save always shows on a new form", async ({ page }) => {
  for (const path of [
    "/entries/new?exercise=1",
    "/cardio/new?machine=treadmill",
    "/weigh-ins/new",
  ]) {
    await go(page, path);
    await expect(page.getByRole("button", { name: "Save" })).toBeVisible();
  }
});

test("saved records survive a reload", async ({ page }) => {
  await go(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("181.4");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.reload();
  await ready(page);
  await expect(todaySection(page)).toContainText("181.4 lb");
});

test.describe("when the server fails", () => {
  test.use({ expectedErrors: [/status of 500/] });

  const fail = { status: 500, json: { error: "Something went wrong" } };

  test("a failed save shows a banner and keeps the form", async ({ page }) => {
    await go(page, "/weigh-ins/new");
    await page.route("**/api/weigh-ins", (route) => route.fulfill(fail));
    await page.getByLabel("Weight").fill("181.4");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toHaveText("Couldn't save. Something went wrong");
    await expect(page.getByLabel("Weight")).toHaveValue("181.4");
    await expect(page.getByRole("button", { name: "Save" })).toBeEnabled();
    expect(new URL(page.url()).pathname).toBe("/weigh-ins/new");
  });

  test("the page says so when the data can't load", async ({ page }) => {
    await page.route("**/api/data", (route) => route.fulfill(fail));
    await page.goto("/");
    await expect(page.getByRole("alert")).toHaveText("Couldn't load your data.");
    await expect(page.getByRole("button", { name: "Try again" })).toBeVisible();
  });
});

test.describe("when the server can't be reached", () => {
  test.use({ expectedErrors: [/ERR_FAILED/] });

  test("a save's banner suggests reloading", async ({ page }) => {
    await go(page, "/weigh-ins/new");
    await page.route("**/api/weigh-ins", (route) => route.abort());
    await page.getByLabel("Weight").fill("180");
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Couldn't save. Couldn't reach the server. Try reloading the page.",
    );
  });

  test("a failed delete shows its banner", async ({ page }) => {
    await go(page, "/entries/10");
    await page.route("**/api/entries/10", (route) => route.abort());
    await page.getByRole("button", { name: "Delete entry" }).click();
    await page.getByRole("button", { name: "Tap again to delete" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Couldn't delete. Couldn't reach the server. Try reloading the page.",
    );
    await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
  });
});
