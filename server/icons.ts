// The icons: line drawings on a 24-unit grid. The app's own are symbols in templates/index.html,
// and exercises' are files in the icons folder beside the people's databases, which everyone
// shares. A file holds the markup inside an icon's stroke group, as a draft does.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { Resvg } from "@resvg/resvg-js";

export type Icon = { name: string; markup: string };

const PAGE = new URL("../templates/index.html", import.meta.url);
/** The rules for drawing icons. */
export const RULES = new URL("../prompts/ICONS.md", import.meta.url);

/** The icons folder beside the database's file, or null for a database in memory. */
export function iconsDir(db: DatabaseSync) {
  const file = db.location();
  return file ? join(dirname(file), "icons") : null;
}

/** The app's own icons. */
export function appIcons(): Icon[] {
  const page = readFileSync(PAGE, "utf8");
  return [...page.matchAll(/<symbol id="icon-([^"]+)"[^>]*><g [^>]*>(.*?)<\/g><\/symbol>/g)].map(
    ([, name, markup]) => ({ name, markup }),
  );
}

/** The icons in the folder, by name. */
export function savedIcons(dir: string | null): Icon[] {
  if (!dir || !existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((file) => file.endsWith(".svg"))
    .sort()
    .map((file) => ({
      name: file.slice(0, -4),
      markup: readFileSync(join(dir, file), "utf8").trim(),
    }));
}

/** The app's icons and then the saved ones. */
export const allIcons = (dir: string | null) => [...appIcons(), ...savedIcons(dir)];

/** The icons a drawing follows: all but the app's dumbbell and scale, which aren't in their style. */
export const examples = (dir: string | null) =>
  allIcons(dir).filter(({ name }) => name !== "dumbbell" && name !== "weigh-in");

/** The icons as symbols for the page. */
export function symbols(icons: Icon[]) {
  return icons
    .map(
      ({ name, markup }) =>
        `<symbol id="icon-${name}" viewBox="0 0 24 24">${group(markup)}</symbol>`,
    )
    .join("\n");
}

const group = (markup: string) =>
  `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${markup}</g>`;

const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SHAPES = new Set(["path", "circle", "ellipse", "line", "polyline", "polygon", "rect"]);

/**
 * Saves an icon, replacing any of the same name. Throws when the name or markup won't do, since
 * the markup goes into the page as it is.
 */
export function saveIcon(dir: string, name: string, markup: string) {
  if (!NAME.test(name)) throw new Error("Name it in lowercase words joined by hyphens.");
  if (appIcons().some((icon) => icon.name === name)) {
    throw new Error(`${name} is one of the app's own icons, which stay as they are.`);
  }
  for (const [, tag] of markup.matchAll(/<\/?([^\s/>]+)/g)) {
    if (!SHAPES.has(tag)) throw new Error(`Use only shapes like path and circle, not ${tag}.`);
  }
  if (/\son[a-z]+\s*=/i.test(markup)) throw new Error("Leave out event handlers.");
  // Throws on markup that doesn't parse.
  new Resvg(`<svg xmlns="http://www.w3.org/2000/svg">${markup}</svg>`);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `${name}.svg`), `${markup.trim()}\n`);
}

// The dark theme's colors from static/app.css: a card's background, the text, and equipment.
const BACKGROUND = "#191e24";
const TEXT = "#ecf9ff";
const EQUIPMENT = "#b7c2d2";

// An icon's stroke group for resvg, which doesn't read CSS variables, so the equipment's is
// swapped for a color.
const colored = (markup: string, equipment: string) =>
  group(markup.replaceAll("var(--icon-equipment)", equipment));

// Sizes in the sheet's pixels: icons at real size are 32 px on a 3× phone screen, ten to a row.
const SMALL = 96;
const LARGE = 432;
const GAP = 48;
const PAD = 36;
const PER_ROW = 10;
const WIDTH = 2 * PAD + PER_ROW * SMALL + (PER_ROW - 1) * GAP;
const LARGE_PER_ROW = 3;
const GRID = Array.from({ length: 25 }, (_, i) => `M${i} 0V24M0 ${i}H24`).join("");

/**
 * A PNG of the icons at real size, ten to a row with the drafts last, and then each draft enlarged
 * on the 24-unit grid.
 */
export function sheet(icons: Icon[], drafts: string[] = []) {
  const small = [...icons.map((icon) => icon.markup), ...drafts];
  const smallHeight = Math.ceil(small.length / PER_ROW) * (SMALL + GAP) - GAP;
  const largeTop = PAD + smallHeight + GAP;
  const height = drafts.length
    ? largeTop + Math.ceil(drafts.length / LARGE_PER_ROW) * (LARGE + GAP) - GAP + PAD
    : PAD + smallHeight + PAD;
  const place = (markup: string, x: number, y: number, size: number) =>
    `<svg x="${x}" y="${y}" width="${size}" height="${size}" viewBox="0 0 24 24">${colored(markup, EQUIPMENT)}</svg>`;
  const parts = small.map((markup, i) =>
    place(
      markup,
      PAD + (i % PER_ROW) * (SMALL + GAP),
      PAD + Math.floor(i / PER_ROW) * (SMALL + GAP),
      SMALL,
    ),
  );
  for (const [i, draft] of drafts.entries()) {
    const x = PAD + (i % LARGE_PER_ROW) * (LARGE + GAP);
    const y = largeTop + Math.floor(i / LARGE_PER_ROW) * (LARGE + GAP);
    parts.push(
      `<svg x="${x}" y="${y}" width="${LARGE}" height="${LARGE}" viewBox="0 0 24 24"><path d="${GRID}" stroke="#fff" stroke-opacity=".13" stroke-width=".05"/></svg>`,
      place(draft, x, y, LARGE),
    );
  }
  const page = `<svg xmlns="http://www.w3.org/2000/svg" width="${WIDTH}" height="${height}" color="${TEXT}"><rect width="100%" height="100%" fill="${BACKGROUND}"/>${parts.join("")}</svg>`;
  return new Resvg(page, { font: { loadSystemFonts: false } }).render().asPng();
}

/**
 * A draft's horizontal visual center, weighting equipment by its brightness, and the extent of its
 * paths, in grid units.
 */
export function measure(draft: string) {
  const size = 480;
  const image = new Resvg(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" color="#fff">${colored(draft, "rgba(255, 255, 255, .75)")}</svg>`,
  );
  const { pixels } = image.render();
  let sum = 0;
  let moment = 0;
  for (let p = 0; p < size * size; p++) {
    sum += pixels[p * 4 + 3];
    moment += pixels[p * 4 + 3] * (p % size);
  }
  // The box includes the strokes, which reach 1 unit past the paths.
  const box = image.getBBox();
  if (!box || !sum) return "nothing drawn";
  const span = (from: number, length: number) =>
    `${(from + 1).toFixed(2)}–${(from + length - 1).toFixed(2)}`;
  return `center ${(moment / sum / (size / 24)).toFixed(2)}, x ${span(box.x, box.width)}, y ${span(box.y, box.height)}`;
}
