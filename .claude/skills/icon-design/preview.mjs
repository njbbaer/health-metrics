// Renders draft icons beside the app's, at list size and enlarged on the 24-unit grid, and prints
// each draft's brightness-weighted horizontal center and the extent of its paths.
// A draft is the markup inside a symbol's stroke group. Blank lines separate drafts.
import { readFileSync } from "node:fs";
import { chromium } from "playwright";

const [draftsFile, out] = process.argv.slice(2);
const root = new URL("../../../", import.meta.url);
const html = readFileSync(new URL("templates/index.html", root), "utf8");
const css = readFileSync(new URL("static/app.css", root), "utf8");
const sprite = html.match(/<svg class="hidden"[^>]*>([\s\S]*?)<\/svg>/)[1];
const appIds = [...sprite.matchAll(/<symbol id="([^"]+)"/g)].map((m) => m[1]);
const group = (body) =>
  `<g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${body}</g>`;
const drafts = readFileSync(draftsFile, "utf8")
  .trim()
  .split(/\n\s*\n/)
  .map(group);
const draftIds = drafts.map((_, i) => `draft-${i}`);
const symbols = drafts.map((d, i) => `<symbol id="draft-${i}" viewBox="0 0 24 24">${d}</symbol>`);
const grid = Array.from({ length: 25 }, (_, i) => `M${i} 0V24M0 ${i}H24`).join("");
const small = (id) => `<svg class="size-8"><use href="#${id}"/></svg>`;
const large = (id) =>
  `<svg width="240" height="240" viewBox="0 0 24 24" class="bg-base-200"><path d="${grid}" stroke="#fff2" stroke-width=".05"/><use href="#${id}"/></svg>`;

const browser = await chromium.launch({ channel: "chrome" });
const page = await browser.newPage({
  deviceScaleFactor: 3,
  viewport: { width: 1200, height: 400 },
});
await page.setContent(`<html data-theme="dark"><style>${css}</style>
<body class="bg-base-100 text-base-content" style="padding:16px">
<svg class="hidden">${sprite}${symbols.join("")}</svg>
<div class="bg-base-200" style="display:flex;gap:16px;padding:12px;width:max-content;border-radius:8px">${[...appIds, ...draftIds].map(small).join("")}</div>
<div style="display:flex;flex-wrap:wrap;gap:16px;margin-top:16px">${draftIds.map(large).join("")}</div></body></html>`);

for (const [i, draft] of drafts.entries()) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="480" height="480" viewBox="0 0 24 24" color="#fff" style="--icon-equipment:rgb(255 255 255 / .75)">${draft}</svg>`;
  const center = await page.evaluate(async (svg) => {
    const img = new Image();
    img.src = `data:image/svg+xml,${encodeURIComponent(svg)}`;
    await img.decode();
    const ctx = new OffscreenCanvas(480, 480).getContext("2d");
    ctx.drawImage(img, 0, 0);
    const { data } = ctx.getImageData(0, 0, 480, 480);
    let sum = 0;
    let moment = 0;
    for (let p = 0; p < 480 * 480; p++) {
      sum += data[p * 4 + 3];
      moment += data[p * 4 + 3] * (p % 480);
    }
    return moment / sum / 20;
  }, svg);
  const box = await page.evaluate((markup) => {
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    svg.innerHTML = markup;
    document.body.append(svg);
    const { x, y, width, height } = svg.firstElementChild.getBBox();
    svg.remove();
    return { x, y, width, height };
  }, draft);
  const span = (a, b) => `${a.toFixed(2)}–${b.toFixed(2)}`;
  console.log(
    `draft-${i}: center ${center.toFixed(2)}, x ${span(box.x, box.x + box.width)}, y ${span(box.y, box.y + box.height)}`,
  );
}
await page.screenshot({ path: out, fullPage: true });
await browser.close();
