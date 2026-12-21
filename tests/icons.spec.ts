import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { missingIcons } from "../server/agent.ts";
import { createApp } from "../server/app.ts";
import { createExercise, openDb } from "../server/db.ts";
import { iconsDir, measure, saveIcon, sheet } from "../server/icons.ts";
import { fakeAgent } from "./fake-agent.ts";

const RAISE =
  '<path style="stroke:var(--icon-equipment)" d="M2.5 5.3h3M4 5.3v6M2.5 11.3h3M18.5 5.3h3M20 5.3v6M18.5 11.3h3"/><path d="M11 3a1 1 0 1 0 2 0a1 1 0 1 0 -2 0M12 7.25v4.25l-2.5 10M12 11.5l2.5 10M12 7.25h-3.5l-2.5 .5l-2 .55M12 7.25h3.5l2.5 .5l2 .55"/>';

/** A database in a fresh folder, beside an icons folder with one icon. */
function dbWithIcons() {
  const dir = mkdtempSync(join(tmpdir(), "health-metrics-"));
  mkdirSync(join(dir, "icons"));
  writeFileSync(join(dir, "icons", "dumbbell-lateral-raise.svg"), `${RAISE}\n`);
  return { db: openDb(join(dir, "nate.db")), dir };
}

test("saved icons join the app's own in the page's sprite", async () => {
  const { db, dir } = dbWithIcons();
  try {
    const page = await (await createApp(db, fakeAgent()).request("/")).text();
    expect(page).toContain('<symbol id="icon-dumbbell"');
    expect(page).toContain(`<symbol id="icon-dumbbell-lateral-raise" viewBox="0 0 24 24"><g `);
    expect(page).toContain(RAISE);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});

test("an icon is saved only with a plain name and nothing but shapes", () => {
  const dir = mkdtempSync(join(tmpdir(), "health-metrics-"));
  try {
    const path = '<path d="M2 12h20"/>';
    expect(() => saveIcon(dir, "Cable curl", path)).toThrow(/lowercase/);
    expect(() => saveIcon(dir, "dumbbell", path)).toThrow(/own icons/);
    expect(() => saveIcon(dir, "curl", "<style>* { color: red }</style>")).toThrow(/not style/);
    expect(() => saveIcon(dir, "curl", '<path onclick="x()" d="M2 12h20"/>')).toThrow(/event/);
    expect(() => saveIcon(dir, "curl", '<path d="M2 12h20">')).toThrow();
    saveIcon(dir, "cable-curl", path);
    expect(readFileSync(join(dir, "cable-curl.svg"), "utf8")).toBe(`${path}\n`);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test("a render shows each draft and measures its center and extent", () => {
  expect(measure(RAISE)).toBe("center 11.97, x 2.50–21.50, y 2.00–21.50");
  expect(measure("")).toBe("nothing drawn");
  expect(sheet([], [RAISE]).subarray(1, 4).toString()).toBe("PNG");
});

test("an exercise misses an icon when it's shown and its glyph names none", () => {
  const { db, dir } = dbWithIcons();
  try {
    const add = (name: string) => createExercise(db, { name, kind: "weighted", notes: "" }).id;
    const raise = add("Dumbbell lateral raise");
    const curl = add("Cable curl");
    const press = add("Machine press");
    const row = add("Cable row");
    const hidden = add("Old machine");
    db.prepare("UPDATE exercises SET glyph = ? WHERE id = ?").run("dumbbell-lateral-raise", raise);
    db.prepare("UPDATE exercises SET glyph = 'gone' WHERE id = ?").run(press);
    db.prepare("UPDATE exercises SET hidden = 1 WHERE id = ?").run(hidden);
    db.prepare(
      "INSERT INTO exercise_images (exercise_id, kind, image, content_type) VALUES (?, 'icon', x'00', 'image/png')",
    ).run(row);
    expect(iconsDir(db)).toBe(join(dir, "icons"));
    expect(missingIcons(db).map(({ id }) => id)).toEqual([curl, press]);
  } finally {
    db.close();
    rmSync(dir, { recursive: true });
  }
});
