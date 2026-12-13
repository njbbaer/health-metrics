import { createCardio } from "../server/db.ts";
import { expect, test } from "./fixtures.ts";
import { arrive, box, go, isoDay } from "./helpers.ts";

test("new cardio and weigh-in forms start empty", async ({ page }) => {
  await go(page, "/weigh-ins/new");
  await expect(page.getByLabel("Weight")).toHaveValue("");
  await go(page, "/cardio/new?machine=stairstepper");
  await expect(page.getByLabel("Duration")).toHaveText("—");
  await expect(page.getByLabel("Interval 1 minutes")).toHaveValue("");
  await expect(page.getByLabel("Interval 1 level")).toHaveValue("");
  await expect(page.getByLabel("Interval 2 minutes")).toHaveCount(0);
});

test("a treadmill interval fits on one row", async ({ page }) => {
  await go(page, "/cardio/1");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  const length = await box(page.getByLabel("Interval 2 minutes"));
  const incline = await box(page.getByLabel("Interval 2 incline %"));
  const remove = await box(page.getByRole("button", { name: "Remove interval" }).last());
  expect(Math.abs(length.y - incline.y)).toBeLessThan(2);
  expect(remove.x + remove.width).toBeLessThanOrEqual(412 - 16);
});

test("interval lengths add up to the session, showing where each ends", async ({ page }) => {
  await go(page, "/cardio/3");
  await expect(page.getByLabel("Interval 2 minutes")).toHaveValue("15");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  const length = page.getByLabel("Interval 3 minutes");
  await expect(length).toBeFocused();
  await length.fill("0");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("main input:user-invalid")).toHaveCount(1);
  await length.fill("5");
  await expect(page.getByText("→ 10:00")).toBeVisible();
  await expect(page.getByText("→ 25:00")).toBeVisible();
  await expect(page.getByText("→ 30:00")).toBeVisible();
  await expect(page.getByLabel("Duration")).toHaveText("30:00");
  await page.getByRole("button", { name: "+", exact: true }).last().click();
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  // 10 minutes at level 8, 15 at level 10, and 5 at level 11.
  await expect(page.locator("main section").nth(1).getByText("2,250 steps")).toBeVisible();
});

test("any interval can be removed while another is left", async ({ page }) => {
  await go(page, "/cardio/3");
  await page.getByRole("button", { name: "Remove interval" }).first().click();
  await page.getByRole("button", { name: "Tap again to remove" }).click();
  await expect(page.getByLabel("Interval 1 level")).toHaveValue("10");
  await expect(page.getByLabel("Duration")).toHaveText("15:00");
  await expect(page.getByRole("button", { name: "Remove interval" })).toHaveCount(0);
});

test("lengths show in minutes to two decimals and times like a stopwatch", async ({ page, db }) => {
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  const { id } = createCardio(db, {
    machine: "stairstepper",
    day: isoDay(-1),
    duration: 3934,
    intervals: [level(0, 8), level(100, 9)],
    notes: "",
  });
  await go(page, `/cardio/${id}`);
  await expect(page.getByLabel("Duration")).toHaveText("1:05:34");
  await expect(page.getByLabel("Interval 1 minutes")).toHaveValue("1.67");
  await expect(page.getByLabel("Interval 2 minutes")).toHaveValue("63.9");
  await expect(page.getByText("→ 1:40")).toBeVisible();
  await expect(page.getByText("→ 1:05:34")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
});

test("a weigh-in shows the weight trend and target as of its day", async ({ page, db }) => {
  db.prepare("INSERT INTO weight_targets (day, rate_lb_per_week) VALUES (?, 0), (?, -0.5)").run(
    isoDay(-9),
    isoDay(-3),
  );
  const trend = page.getByRole("region", { name: "Trend" });
  const rate = trend.getByText(/^[−+]?[\d.]+ ± [\d.]+ lb\/wk$/);
  const tooFew = trend.getByText("Not enough weigh-ins yet");
  await go(page, "/weigh-ins/new");
  await expect(trend).toContainText("Trend · target −0.5 lb/wk");
  await expect(trend.getByText(/^[\d.]+ lb$/)).toBeVisible();
  await expect(rate).toBeVisible();
  await expect(tooFew).toBeHidden();

  // The seed's second weigh-in is a week ago, with only one before it.
  await go(page, "/weigh-ins/2");
  await expect(trend).toContainText("Trend · target 0 lb/wk");
  await expect(tooFew).toBeVisible();
  await expect(rate).toBeHidden();
});
