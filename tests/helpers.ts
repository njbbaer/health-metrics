import type { Locator, Page } from "@playwright/test";

export async function ready(page: Page) {
  await page.waitForFunction("!document.querySelector('[x-cloak]')");
}

export async function go(page: Page, path: string) {
  await page.goto(path);
  await ready(page);
}

/** Waits for the app to show a URL whose path and query are `path`, or match it. */
export async function arrive(page: Page, path: string | RegExp) {
  await page.waitForURL((url) => {
    const here = url.pathname + url.search;
    return typeof path === "string" ? here === path : path.test(here);
  });
}

/** Fills in the first set on a new entry for a weighted exercise. */
export async function fillFirstSet(page: Page) {
  await page.getByLabel("Set 1 lb", { exact: true }).fill("100");
  await page.getByLabel("Set 1 reps", { exact: true }).fill("10");
}

/** Fills in a new stairstepper session: 10 minutes at level 8. */
export async function fillStairstepper(page: Page) {
  await page.getByLabel("minutes", { exact: true }).fill("10");
  await page.getByLabel("Interval 1 level").fill("8");
}

export async function setDate(page: Page, daysAgo: number) {
  await page.evaluate((n) => {
    const el = document.querySelector<HTMLInputElement>("input[type=date]");
    if (!el) throw new Error("No date field");
    const d = new Date();
    d.setDate(d.getDate() - n);
    el.value = d.toLocaleDateString("en-CA");
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }, daysAgo);
}

export function todaySection(page: Page) {
  return page.locator("main section").first();
}

export async function box(locator: Locator) {
  const rect = await locator.boundingBox();
  if (!rect) throw new Error(`${locator} isn't visible`);
  return rect;
}

/** A solid-color image file for upload fields, drawn by the browser. */
export async function image(
  page: Page,
  name: string,
  width: number,
  height: number,
  mimeType: "image/png" | "image/jpeg",
) {
  const bytes = await page.evaluate(
    async ([w, h, type]) => {
      const canvas = new OffscreenCanvas(w, h);
      const context = canvas.getContext("2d");
      if (!context) throw new Error("No canvas");
      context.fillStyle = "rgb(200, 60, 40)";
      context.fillRect(0, 0, w, h);
      const blob = await canvas.convertToBlob({ type });
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    [width, height, mimeType] as const,
  );
  return { name, mimeType, buffer: Buffer.from(bytes) };
}

function daysFromToday(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return d;
}

/** The local date `offset` days from today, as YYYY-MM-DD. */
export function isoDay(offset = 0) {
  return daysFromToday(offset).toLocaleDateString("en-CA");
}

const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** The feed's heading for a day before yesterday, like "Mon, Nov 23", with the year if it differs. */
export function dayHeading(offset: number) {
  const d = daysFromToday(offset);
  const label = `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return d.getFullYear() === new Date().getFullYear() ? label : `${label}, ${d.getFullYear()}`;
}
