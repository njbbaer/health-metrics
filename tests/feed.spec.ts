import { expect, test } from "./fixtures.ts";
import { db, go, ready } from "./helpers.ts";

test("weigh-in on a rest day is listed", async ({ page }) => {
  await go(page, "/");
  const restDay = await page.evaluate<string>("dayLabel(isoDay(-7))");
  const section = page.locator("main section", {
    has: page.getByRole("heading", { name: restDay }),
  });
  await expect(section.getByText("Weigh-in")).toBeVisible();
  await expect(section.getByText("182.8 lb")).toBeVisible();
});

test("entry note shows in feed", async ({ page }) => {
  await go(page, "/");
  await expect(
    page.locator("main section").nth(1).getByText("Left elbow felt off"),
  ).toBeVisible();
});

test("day note add, edit, and clear", async ({ page }) => {
  await go(page, "/");
  const dialog = page.getByRole("dialog", { name: "Day note" });
  await page.getByRole("heading", { name: "Today" }).click();
  await expect(dialog.getByText("Note · Today")).toBeVisible();
  await expect(dialog.getByRole("textbox")).toBeFocused();
  await page.keyboard.type("  Sick, low energy ");
  await dialog.getByRole("button", { name: "Save" }).click();
  const today = page.locator("main section").first();
  await expect(today.getByText("Sick, low energy")).toBeVisible();
  const day = await page.evaluate<string>("isoDay(0)");
  expect((await db(page)).dayNotes[day]).toBe("Sick, low energy");

  await page.reload();
  await ready(page);
  await today.getByText("Sick, low energy").click();
  await expect(dialog.getByRole("textbox")).toHaveValue("Sick, low energy");
  await dialog.getByRole("textbox").fill("");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(today.getByText("Sick, low energy")).toHaveCount(0);
  expect((await db(page)).dayNotes).not.toHaveProperty(day);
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

test("formatting", async ({ page }) => {
  await go(page, "/");
  expect(await page.evaluate("fmtNum(26.25)")).toBe("26.25");
  expect(await page.evaluate("fmtNum(1870)")).toBe("1,870");
  expect(await page.evaluate("dayLabel('2020-03-02')")).toBe("Mon, Mar 2, 2020");
  const recent = await page.evaluate<string>("isoDay(-3)");
  const today = await page.evaluate<string>("isoDay(0)");
  const label = await page.evaluate<string>(`dayLabel('${recent}')`);
  const year = recent.slice(0, 4);
  expect(label.endsWith(year)).toBe(year !== today.slice(0, 4));
});
