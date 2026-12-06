import { createCardio } from "../db.ts";
import { expect, test } from "./fixtures.ts";
import { arrive, box, go, isoDay } from "./helpers.ts";

test("new cardio and weigh-in forms start empty", async ({ page }) => {
  await go(page, "/weigh-ins/new");
  await expect(page.getByLabel("Weight")).toHaveValue("");
  await go(page, "/cardio/new?machine=stairstepper");
  await expect(page.getByLabel("minutes", { exact: true })).toHaveValue("");
  await expect(page.getByLabel("Interval 1 level")).toHaveValue("");
  await expect(page.getByLabel("Interval 2 start")).toHaveCount(0);
});

test("a treadmill interval fits on one row", async ({ page }) => {
  await go(page, "/cardio/1");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  const start = await box(page.getByLabel("Interval 2 start"));
  const incline = await box(page.getByLabel("Interval 2 incline %"));
  const remove = await box(page.getByRole("button", { name: "Remove interval" }));
  expect(Math.abs(start.y - incline.y)).toBeLessThan(2);
  expect(remove.x + remove.width).toBeLessThanOrEqual(412 - 16);
});

test("interval starts go in order, before the session ends", async ({ page }) => {
  await go(page, "/cardio/3");
  await page.getByRole("button", { name: "+ Add interval" }).click();
  const start = page.getByLabel("Interval 3 start");
  await expect(start).toBeFocused();
  for (const minute of ["10", "25", "24.999"]) {
    await start.fill(minute);
    await page.getByRole("button", { name: "Save" }).click();
    await expect(page.locator("main input:user-invalid")).toHaveCount(1);
    await expect(start).toHaveJSProperty("validity.valid", false);
  }
  await start.fill("20");
  await page.getByRole("button", { name: "+", exact: true }).last().click();
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  // 10 minutes at level 8, 10 at level 10, and 5 at level 11.
  await expect(page.locator("main section").nth(1).getByText("1,860 steps")).toBeVisible();
});

test("times show in minutes to two decimals and come back unchanged", async ({ page, db }) => {
  const level = (start: number, level: number) => ({ start, level, speed: null, incline: null });
  const { id } = createCardio(db, {
    machine: "stairstepper",
    day: isoDay(-1),
    duration: 1234,
    intervals: [level(0, 8), level(100, 9)],
    notes: "",
  });
  await go(page, `/cardio/${id}`);
  await expect(page.getByLabel("minutes", { exact: true })).toHaveValue("20.57");
  await expect(page.getByLabel("Interval 2 start")).toHaveValue("1.67");
  await expect(page.getByRole("button", { name: "Save" })).toBeHidden();
});
