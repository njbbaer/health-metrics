import type { Page } from "@playwright/test";
import { createWeighIn, loadData } from "../server/db.ts";
import { expect, test } from "./fixtures.ts";
import { arrive, dayHeading, go, isoDay, ready, setDate, todaySection } from "./helpers.ts";

test("weigh-in on a rest day is listed", async ({ page }) => {
  await go(page, "/");
  const section = page.locator("main section", {
    has: page.getByText(dayHeading(-7), { exact: true }),
  });
  await expect(section.getByText("Weigh-in")).toBeVisible();
  await expect(section.getByText("182.8 lb")).toBeVisible();
});

test("entry note shows in feed", async ({ page }) => {
  await go(page, "/");
  await expect(page.locator("main section").nth(1).getByText("Left elbow felt off")).toBeVisible();
});

test("day note add, edit, and clear", async ({ page, db }) => {
  await go(page, "/");
  const dialog = page.getByRole("dialog", { name: "Day note" });
  await page.getByRole("heading", { name: "Today" }).click();
  await expect(dialog.getByText("Note · Today")).toBeVisible();
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("  Sick, low energy ");
  await dialog.getByRole("button", { name: "Save" }).click();
  const today = page.locator("main section").first();
  await expect(today.getByText("Sick, low energy")).toBeVisible();
  const day = isoDay(0);
  expect(loadData(db).dayNotes[day]).toBe("Sick, low energy");

  await page.reload();
  await ready(page);
  await today.getByText("Sick, low energy").click();
  await expect(dialog.getByRole("textbox")).toHaveValue("Sick, low energy");
  await dialog.getByRole("textbox").fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(today.getByText("Sick, low energy")).toHaveCount(0);
  expect(loadData(db).dayNotes).not.toHaveProperty(day);
});

test("cancel discards day note", async ({ page }) => {
  await go(page, "/");
  await page.getByRole("heading", { name: "Today" }).click();
  await page.keyboard.type("Never saved");
  await page
    .getByRole("dialog", { name: "Day note" })
    .getByRole("button", { name: "Cancel" })
    .click();
  await expect(page.getByText("Never saved")).toHaveCount(0);
});

test("numbers show thousands separators and up to two decimals", async ({ page }) => {
  await go(page, "/");
  await expect(page.locator("main section").nth(1).getByText("1,830 steps")).toBeVisible();
  await go(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("182.25");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await expect(todaySection(page).getByText("182.25 lb")).toBeVisible();
});

test("treadmill distance comes from its intervals", async ({ page }) => {
  await go(page, "/cardio/1");
  await page.getByLabel("Interval 1 minutes").fill("10");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  await page.getByLabel("Interval 2 minutes").fill("10");
  const mph = page.getByLabel("Interval 2 mph");
  await mph.locator("..").getByRole("button", { name: "+" }).click();
  await expect(mph).toHaveValue("4.3");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const day = page.locator("main section", {
    has: page.getByText(dayHeading(-9), { exact: true }),
  });
  // 10 minutes at 3.3 mph and 10 at 4.3.
  await expect(day.getByText("1.27 mi")).toBeVisible();
});

test("days outside this year show the year", async ({ page }) => {
  await go(page, "/weigh-ins/new");
  await setDate(page, 400);
  await page.getByLabel("Weight").fill("180");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await expect(page.getByText(dayHeading(-400), { exact: true })).toBeVisible();
});

// What the app sees when you switch back to it from another app.
async function comeBack(page: Page) {
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
}

test("coming back to the app shows changes made elsewhere", async ({ page, db }) => {
  await go(page, "/");
  createWeighIn(db, { day: isoDay(0), weight: 179.5, notes: "" });
  await comeBack(page);
  await expect(todaySection(page).getByText("179.5 lb")).toBeVisible();
});

test("changes from elsewhere wait until you leave an open form", async ({ page, db }) => {
  await go(page, "/entries/10");
  createWeighIn(db, { day: isoDay(-2), weight: 179.5, notes: "" });
  await comeBack(page);
  await page.getByRole("button", { name: "+", exact: true }).first().click();
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const day = page.locator("main section").nth(1);
  await expect(day.getByText("155×10", { exact: true })).toBeVisible();
  await expect(day.getByText("179.5 lb")).toBeVisible();
});

test("coming back on a new day moves Today", async ({ page }) => {
  await page.clock.install();
  await go(page, "/weigh-ins/new");
  await page.getByLabel("Weight").fill("180");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await page.clock.setSystemTime(Date.now() + 86_400_000);
  await comeBack(page);
  await expect(page.getByRole("heading", { name: "Yesterday" })).toBeVisible();
  await expect(todaySection(page)).toContainText("Nothing logged yet");
});
