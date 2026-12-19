import type { Locator, Page } from "@playwright/test";
import { addTip, getImage, loadData, setImage } from "../server/db.ts";
import { expect, test } from "./fixtures.ts";
import { arrive, box, go, image, ready, setDate } from "./helpers.ts";

const TRASH = /^(Remove set|Tap again to remove)$/;

test("tapping a number selects it", async ({ page }) => {
  await go(page, "/entries/10");
  const weight = page.getByLabel("Set 1 lb", { exact: true });
  const reps = page.getByLabel("Set 1 reps", { exact: true });
  await expect(weight).toHaveValue("150");
  await weight.click();
  await page.keyboard.type("155");
  await expect(weight).toHaveValue("155");
  await reps.click();
  await page.keyboard.type("9");
  await reps.click();
  await page.keyboard.type("8");
  await expect(reps).toHaveValue("8");
});

test("tapping −/+ keeps the number being typed focused", async ({ page }) => {
  await go(page, "/entries/10");
  const weight = page.getByLabel("Set 1 lb", { exact: true });
  const reps = page.getByLabel("Set 1 reps", { exact: true });
  await reps.tap();
  await weight.locator("..").getByRole("button", { name: "+" }).tap();
  await expect(weight).toHaveValue("155");
  await expect(reps).toBeFocused();
});

test("Save is a bar at the bottom, or the end of the form on a short screen", async ({ page }) => {
  await page.setViewportSize({ width: 412, height: 500 });
  await go(page, "/entries/10");
  await page.getByLabel("Set 1 reps", { exact: true }).fill("11");
  const save = page.getByRole("button", { name: "Save" });
  const end = await box(page.getByRole("button", { name: "Delete entry" }));
  expect((await box(save)).y - (end.y + end.height)).toBeCloseTo(16, 0);
  await page.setViewportSize({ width: 412, height: 915 });
  const bar = await box(save);
  expect(bar.y + bar.height).toBeCloseTo(915 - 12, 0);
});

test("invalid values block save", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  await page.getByLabel("Set 1 reps", { exact: true }).click();
  await page.keyboard.type("8.5");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("main input:user-invalid")).toHaveCount(2);
  expect(page.url()).toMatch(/\/entries\/new\?exercise=1$/);
  const errorColor = await page.evaluate(() => {
    const d = document.createElement("div");
    d.style.color = "var(--color-error)";
    document.body.append(d);
    const color = getComputedStyle(d).color;
    d.remove();
    return color;
  });
  const empty = page.getByLabel("Set 1 lb", { exact: true });
  expect(await empty.evaluate((e) => getComputedStyle(e).borderTopColor)).toBe(errorColor);
});

test("removing a set takes two taps", async ({ page }) => {
  await go(page, "/entries/10");
  const trash = page.getByRole("button", { name: TRASH });
  const armed = page.getByRole("button", { name: "Tap again to remove" });
  await expect(trash).toHaveCount(4);
  await trash.nth(3).click();
  await expect(armed).toHaveCount(1);
  await expect(trash).toHaveCount(4);
  await page.getByRole("button", { name: "+", exact: true }).first().click();
  await expect(armed).toHaveCount(0);
  await trash.nth(3).click();
  await trash.nth(3).click();
  await expect(trash).toHaveCount(3);
});

test("save is disabled with no sets", async ({ page }) => {
  await go(page, "/entries/new?exercise=7");
  await page.getByRole("button", { name: "Remove set" }).click();
  await page.getByRole("button", { name: "Tap again to remove" }).click();
  await expect(page.getByRole("button", { name: "Save" })).toBeDisabled();
});

test("added weight of zero saves as null", async ({ page, db }) => {
  await go(page, "/entries/new?exercise=5");
  const added = page.getByLabel("Set 1 added lb", { exact: true });
  await page.getByLabel("Set 1 reps", { exact: true }).fill("8");
  await page.getByRole("button", { name: "+", exact: true }).nth(1).click();
  await expect(added).toHaveValue("5");
  await page.getByRole("button", { name: "−", exact: true }).nth(1).click();
  await expect(added).toHaveValue("0");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  const pullup = loadData(db)
    .entries.filter((e) => e.exerciseId === 5)
    .at(-1);
  expect(pullup?.sets[0].weight).toBeNull();
});

test("note stays open when cleared", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  await page.getByText("+ Note").click();
  await page.locator("main textarea").fill("x");
  await page.locator("main textarea").press("Backspace");
  await expect(page.locator("details")).toHaveAttribute("open", "");
});

test("clearing the date keeps the previous one", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  await page.evaluate(() => {
    const el = document.querySelector<HTMLInputElement>("input[type=date]");
    if (!el) throw new Error("No date field");
    el.value = "";
    el.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await expect(page.getByRole("button", { name: "Today" })).toBeVisible();
});

async function openEdit(page: Page, exerciseId: number) {
  await go(page, `/entries/new?exercise=${exerciseId}`);
  await page.getByRole("button", { name: "Edit exercise" }).click();
  return page.locator("dialog[open]");
}

test("edit name and note", async ({ page, db }) => {
  const dialog = await openEdit(page, 8);
  await dialog.getByLabel("Name").fill("Rope Pushdown");
  await dialog.getByLabel("Note").fill("Rope attachment, high pulley");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Rope Pushdown" })).toBeVisible();
  const exercise = loadData(db).exercises.find((e) => e.id === 8);
  expect(exercise).toMatchObject({
    name: "Rope Pushdown",
    notes: "Rope attachment, high pulley",
  });
});

test("renaming to an existing name is blocked", async ({ page, db }) => {
  const dialog = await openEdit(page, 8);
  const name = dialog.getByLabel("Name");
  await name.fill("bicep curl");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeVisible();
  expect(await name.evaluate((e: HTMLInputElement) => e.validationMessage)).toContain(
    "already exists",
  );
  const exercise = loadData(db).exercises.find((e) => e.id === 8);
  expect(exercise?.name).toBe("Tricep Pushdown");
});

test("cancel discards edits", async ({ page }) => {
  const dialog = await openEdit(page, 1);
  await dialog.getByLabel("Name").fill("Something else");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
  await page.getByRole("button", { name: "Edit exercise" }).click();
  await expect(page.locator("dialog[open]").getByLabel("Name")).toHaveValue("Lat Pulldown");
});

test("icon is shrunk and shown on the Add screen", async ({ page }) => {
  const dialog = await openEdit(page, 2);
  const icon = await image(page, "icon.png", 1024, 1024, "image/png");
  await dialog.locator("input[type=file]:not([capture])").setInputFiles(icon);
  await expect(dialog.getByRole("button", { name: "Replace" })).toBeVisible();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(page.locator("header img")).toBeVisible();
  const size = await page.locator("header img").evaluate(async (img: HTMLImageElement) => {
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  expect(size).toEqual([256, 256]);
  await go(page, "/new");
  await expect(
    page.locator("main:visible .list-row", { hasText: "Incline DB Press" }).locator("img"),
  ).toBeVisible();
});

test("photo is shrunk, kept, and removed", async ({ page, db }) => {
  const dialog = await openEdit(page, 1);
  const photo = await image(page, "machine.jpg", 3000, 4000, "image/jpeg");
  await dialog.locator("input[capture]").setInputFiles(photo);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  expect(getImage(db, 1, "photo")?.contentType).toBe("image/webp");
  await page.reload();
  await ready(page);
  await page.getByRole("button", { name: "Edit exercise" }).click();
  await expect(dialog.getByRole("button", { name: "Retake" })).toBeVisible();
  const size = await dialog
    .locator("img")
    .last()
    .evaluate(async (img: HTMLImageElement) => {
      await img.decode();
      return [img.naturalWidth, img.naturalHeight];
    });
  expect(size).toEqual([1659, 2212]);
  await dialog.getByRole("button", { name: "Remove" }).last().click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await page.getByRole("button", { name: "Edit exercise" }).click();
  await expect(dialog.getByRole("button", { name: "Take photo" })).toBeVisible();
});

test("the edit dialog doesn't focus a text field", async ({ page }) => {
  const dialog = await openEdit(page, 1);
  await expect(dialog).toBeFocused();
});

test("header taps", async ({ page }) => {
  await go(page, "/entries/new?exercise=1");
  const dialog = page.locator("dialog[aria-label='Edit exercise']");
  const edit = await box(page.getByRole("button", { name: "Edit exercise" }));
  const name = await box(page.getByRole("heading", { name: "Lat Pulldown" }));
  const middle = edit.y + edit.height / 2;
  // The icon, the name, and the empty space after the name.
  const taps = [
    [edit.x + 24, middle],
    [name.x + 10, name.y + name.height / 2],
    [edit.x + edit.width - 30, middle],
  ];
  for (const [x, y] of taps) {
    await page.mouse.click(x, y);
    await expect(dialog).toHaveAttribute("open", "");
    await page.getByRole("button", { name: "Cancel" }).click();
    await expect(dialog).not.toHaveAttribute("open", "");
  }
  await page.getByRole("button", { name: "Today" }).click();
  await expect(dialog).not.toHaveAttribute("open", "");
});

test("negative added weight for assist", async ({ page, db }) => {
  await go(page, "/entries/new?exercise=10");
  await expect(page.locator("main:visible").getByText("−50×10", { exact: true })).toBeVisible();
  const added = page.getByLabel("Set 1 added lb", { exact: true });
  await page.getByLabel("Set 1 reps", { exact: true }).fill("10");
  await added.fill("-50");
  await page.getByRole("button", { name: "−", exact: true }).nth(1).click();
  await expect(added).toHaveValue("-55");
  await page.getByRole("button", { name: "Save" }).click();
  await arrive(page, "/");
  await expect(
    page.locator("main section").first().getByText("−55×10", { exact: true }),
  ).toBeVisible();
  const dip = loadData(db)
    .entries.filter((e) => e.exerciseId === 10)
    .at(-1);
  expect(dip?.sets.map((s) => s.weight)).toEqual([-55]);
});

test("empty added weight shows a faded zero", async ({ page }) => {
  await go(page, "/entries/new?exercise=5");
  await expect(page.getByLabel("Set 1 added lb", { exact: true })).toHaveAttribute(
    "placeholder",
    "0",
  );
  await expect(page.getByLabel("Set 1 reps", { exact: true })).not.toHaveAttribute(
    "placeholder",
    "0",
  );
});

test("moving an entry later doesn't make it its own last time", async ({ page }) => {
  await go(page, "/entries/10");
  const last = page.getByRole("link", { name: /^Last time/ });
  await expect(last).toHaveAttribute("href", "/entries/1");
  await setDate(page, 0);
  await expect(last).toHaveAttribute("href", "/entries/1");
});

function tips(page: Page | Locator) {
  return page.getByRole("list", { name: "Tips" }).getByRole("listitem");
}

test("tips show oldest first on a new entry, but not on a saved one", async ({ page, db }) => {
  addTip(db, 1, "Go up 5 lb");
  addTip(db, 1, "Pause at the bottom");
  await go(page, "/entries/new?exercise=1");
  await expect(tips(page)).toHaveText(["Go up 5 lb", "Pause at the bottom"]);
  await go(page, "/entries/10");
  await expect(page.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
  await expect(tips(page)).toHaveCount(0);
});

test("dismissing a tip hides it for good but keeps it", async ({ page, db }) => {
  addTip(db, 1, "Go up 5 lb");
  await go(page, "/entries/new?exercise=1");
  await page.getByRole("button", { name: "Dismiss tip" }).click();
  await expect(tips(page)).toHaveCount(0);
  expect(db.prepare("SELECT dismissed_at FROM tips").get()).toEqual({
    dismissed_at: expect.any(String),
  });
  await page.reload();
  await ready(page);
  await expect(page.getByRole("heading", { name: "Lat Pulldown" })).toBeVisible();
  await expect(tips(page)).toHaveCount(0);
});

test("tips are added and dismissed in the edit dialog", async ({ page, db }) => {
  addTip(db, 1, "Go up 5 lb");
  let dialog = await openEdit(page, 1);
  await expect(tips(dialog)).toHaveText(["Go up 5 lb"]);
  await dialog.getByRole("button", { name: "Dismiss tip" }).click();
  const newTip = dialog.getByLabel("New tip");
  await newTip.fill("Pause at the bottom");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await newTip.fill("Slow down");
  await newTip.press("Enter");
  await expect(dialog).toBeVisible();
  await expect(tips(dialog)).toHaveText(["Pause at the bottom", "Slow down"]);
  // Text left in the field is saved too.
  await newTip.fill("Breathe");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  const saved = ["Pause at the bottom", "Slow down", "Breathe"];
  await expect(tips(page)).toHaveText(saved);
  expect(loadData(db).exercises[0].tips.map((t) => t.text)).toEqual(saved);

  dialog = await openEdit(page, 1);
  await expect(newTip).toHaveValue("");
  await dialog.getByRole("button", { name: "Dismiss tip" }).first().click();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(tips(page)).toHaveText(saved);
});

test("saving the dialog leaves alone tips added since it opened", async ({ page, db }) => {
  const dialog = await openEdit(page, 1);
  addTip(db, 1, "Added from chat");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toBeHidden();
  expect(loadData(db).exercises[0].tips.map((t) => t.text)).toEqual(["Added from chat"]);
});

test.describe("when the server fails", () => {
  test.use({ expectedErrors: [/status of 500/] });

  test("a failed dismissal keeps the tip and says so", async ({ page, db }) => {
    addTip(db, 1, "Go up 5 lb");
    await go(page, "/entries/new?exercise=1");
    await page.route("**/api/tips/1", (route) =>
      route.fulfill({ status: 500, json: { error: "Something went wrong" } }),
    );
    await page.getByRole("button", { name: "Dismiss tip" }).click();
    await expect(page.getByRole("alert")).toHaveText(
      "Couldn't dismiss the tip. Something went wrong",
    );
    await expect(tips(page)).toHaveText(["Go up 5 lb"]);
  });
});

test.describe("when an upload fails", () => {
  test.use({ expectedErrors: [/status of 500/] });

  test("saving tips again only adds the ones that didn't save", async ({ page, db }) => {
    const dialog = await openEdit(page, 1);
    for (const text of ["First", "Second"]) {
      await dialog.getByLabel("New tip").fill(text);
      await dialog.getByLabel("New tip").press("Enter");
    }
    let posts = 0;
    await page.route("**/api/exercises/1/tips", (route) => {
      posts += 1;
      return posts === 2
        ? route.fulfill({ status: 500, json: { error: "Something went wrong" } })
        : route.continue();
    });
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Couldn't save the exercise. Something went wrong",
    );
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    expect(loadData(db).exercises[0].tips.map((t) => t.text)).toEqual(["First", "Second"]);
  });

  test("saving the exercise again doesn't upload an image that saved", async ({ page }) => {
    const dialog = await openEdit(page, 1);
    const icon = await image(page, "icon.png", 64, 64, "image/png");
    await dialog.locator("input[type=file]:not([capture])").setInputFiles(icon);
    await expect(dialog.getByRole("button", { name: "Replace" })).toBeVisible();
    const photo = await image(page, "machine.jpg", 40, 30, "image/jpeg");
    await dialog.locator("input[capture]").setInputFiles(photo);
    await expect(dialog.getByRole("button", { name: "Retake" })).toBeVisible();
    let iconUploads = 0;
    await page.route("**/api/exercises/1/images/icon", (route) => {
      iconUploads += 1;
      return route.continue();
    });
    await page.route(
      "**/api/exercises/1/images/photo",
      (route) => route.fulfill({ status: 500, json: { error: "Something went wrong" } }),
      { times: 1 },
    );
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    expect(iconUploads).toBe(1);
  });

  test("saving the exercise again only redoes what didn't save", async ({ page, db }) => {
    const icon = await image(page, "icon.png", 64, 64, "image/png");
    setImage(db, 1, "icon", new Uint8Array(icon.buffer), icon.mimeType);
    const dialog = await openEdit(page, 1);
    await dialog.getByLabel("Name").fill("Wide Lat Pulldown");
    await dialog.getByRole("button", { name: "Remove" }).click();
    await page.route(
      "**/api/exercises/1/images/photo",
      (route) => route.fulfill({ status: 500, json: { error: "Something went wrong" } }),
      { times: 1 },
    );
    await dialog
      .locator("input[capture]")
      .setInputFiles(await image(page, "machine.jpg", 40, 30, "image/jpeg"));
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog.getByRole("alert")).toHaveText(
      "Couldn't save the exercise. Something went wrong",
    );
    await expect(page.getByRole("heading", { name: "Wide Lat Pulldown" })).toBeVisible();
    await dialog.getByRole("button", { name: "Save" }).click();
    await expect(dialog).toBeHidden();
    expect(loadData(db).exercises.find((e) => e.id === 1)).toMatchObject({
      name: "Wide Lat Pulldown",
      icon: null,
      photo: expect.stringMatching(/\/photo\?v=/),
    });
  });
});
