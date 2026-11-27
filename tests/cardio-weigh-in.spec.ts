import { expect, test } from "./fixtures.ts";
import { box, go, setDate } from "./helpers.ts";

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

test("treadmill fields fill two rows", async ({ page }) => {
  await go(page, "/cardio/1");
  const boxes = [];
  for (const name of ["minutes", "mph", "incline %", "distance (mi)"]) {
    boxes.push(await box(page.getByLabel(name, { exact: true })));
  }
  const rows = new Set(boxes.map((b) => Math.round(b.y)));
  expect(rows.size).toBe(2);
});

test("steps spans the row", async ({ page }) => {
  await go(page, "/cardio/new");
  const steps = await box(page.getByLabel("steps", { exact: true }));
  const left = await box(page.getByRole("radio", { name: "Treadmill" }));
  const right = await box(page.getByRole("radio", { name: "Stairstepper" }));
  expect(Math.abs(steps.x - left.x)).toBeLessThan(2);
  expect(Math.abs(steps.x + steps.width - right.x - right.width)).toBeLessThan(2);
});
