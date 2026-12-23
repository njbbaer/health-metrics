import { createExercise } from "../server/db.ts";
import { platesFor } from "../static/plates.js";
import { expect, test } from "./fixtures.ts";
import { go } from "./helpers.ts";

test("a weight takes the fewest plates that make it", () => {
  expect(platesFor(190, 2)).toEqual({ plates: [45, 45, 5], weight: 190 });
  expect(platesFor(175, 2)).toEqual({ plates: [45, 25, 10, 5, 2.5], weight: 175 });
  expect(platesFor(90, 1)).toEqual({ plates: [45, 45], weight: 90 });
  expect(platesFor(0, 2)).toEqual({ plates: [], weight: 0 });

  // The fewest for each multiple of 2.5 lb, from the fewest for the lighter ones.
  const fewest = [0];
  for (let i = 1; i <= 200; i++) {
    const lighter = [1, 2, 4, 10, 18].filter((n) => n <= i).map((n) => fewest[i - n]);
    fewest.push(1 + Math.min(...lighter));
    expect(platesFor(i * 2.5, 1).plates).toHaveLength(fewest[i]);
  }
});

test("a weight plates can't make gets the closest below it", () => {
  expect(platesFor(112, 2)).toEqual({ plates: [45, 10], weight: 110 });
  expect(platesFor(2, 1)).toEqual({ plates: [], weight: 0 });
});

test("a mistyped weight stops at a full side", () => {
  expect(platesFor(1e30, 2)).toEqual({ plates: Array(20).fill(45), weight: 1800 });
});

test("the plate hint follows the latest set, starting from last time's first", async ({
  page,
  db,
}) => {
  // Last time's sets were 150, 150, 150, and 130 lb.
  db.exec("UPDATE exercises SET plate_sides = 2 WHERE id = 1");
  await go(page, "/entries/new?exercise=1");
  const hint = page.getByRole("region", { name: "Plates" });
  const plates = hint.getByRole("img");
  await expect(hint).toContainText("Plates · 150 lb");
  await expect(plates).toHaveAccessibleName("45, 25, 5 on each side");

  await page.getByLabel("Set 1 lb", { exact: true }).fill("190");
  await expect(plates).toHaveAccessibleName("45, 45, 5 on each side");
  await page.getByRole("button", { name: "Add set" }).click();
  await expect(plates).toHaveAccessibleName("45, 45, 5 on each side");
  await page.getByLabel("Set 2 lb", { exact: true }).fill("112");
  await expect(hint).toContainText("Plates · 110 of 112 lb");
  await expect(plates).toHaveAccessibleName("45, 10 on each side");
  await expect(plates).toHaveText(/^\s*10\s*45\s*45\s*10\s*$/);
});

test("plates that go in one place show once, and the bar is empty without a weight", async ({
  page,
  db,
}) => {
  const { id } = createExercise(db, { name: "T-bar row", kind: "weighted", notes: "" });
  db.prepare("UPDATE exercises SET plate_sides = 1 WHERE id = ?").run(id);
  await go(page, `/entries/new?exercise=${id}`);
  const hint = page.getByRole("region", { name: "Plates" });
  await expect(hint.getByRole("img")).toHaveAccessibleName("No plates");
  await page.getByLabel("Set 1 lb", { exact: true }).fill("90");
  await expect(hint).toContainText("Plates · 90 lb");
  await expect(hint.getByRole("img")).toHaveAccessibleName("45, 45");
  await expect(hint.getByRole("img")).toHaveText(/^\s*45\s*45\s*$/);
});

test("exercises without plates show no plate hint", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  await expect(page.getByRole("region", { name: "Plates" })).toHaveCount(0);
});
