import { expect, test } from "./fixtures.ts";
import { arrive, box, go, setDate } from "./helpers.ts";

test("existing cardio can switch machine", async ({ page }) => {
  await go(page, "/cardio/3");
  await page.getByLabel("Treadmill").check();
  await expect(page.locator("main").getByText(/^mph$/i)).toBeVisible();
});

test("weigh-in refills on date change", async ({ page }) => {
  await go(page, "/weigh-ins/new");
  await setDate(page, 5);
  await expect(page.getByLabel("Weight")).toHaveValue("182.8");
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
