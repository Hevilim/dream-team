// Renders the PNG app icons and the Open Graph image from inline SVG/HTML.
// Usage: node scripts/make-icons.mjs   (needs `npx playwright install chromium` once)
import { chromium } from 'playwright';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const pub = path.resolve(here, '../public');
const font = (file) =>
  `data:font/woff2;base64,${fs.readFileSync(path.resolve(here, '../node_modules', file)).toString('base64')}`;
const fonts = `<style>
@font-face{font-family:'Unbounded';font-weight:200 900;src:url(${font('@fontsource-variable/unbounded/files/unbounded-latin-wght-normal.woff2')}) format('woff2')}
@font-face{font-family:'Inter';font-weight:100 900;src:url(${font('@fontsource-variable/inter/files/inter-latin-wght-normal.woff2')}) format('woff2')}
@font-face{font-family:'Inter';font-weight:100 900;src:url(${font('@fontsource-variable/inter/files/inter-cyrillic-wght-normal.woff2')}) format('woff2');unicode-range:U+0400-045F}
@font-face{font-family:'Inter';font-weight:100 900;src:url(${font('@fontsource-variable/inter/files/inter-cyrillic-ext-wght-normal.woff2')}) format('woff2');unicode-range:U+0460-052F}
</style>`;

const PAPER = '#F8F6F0';
const INK = '#16150F';
const YELLOW = '#FFE14D';
// The mark: a bold D (32 px grid). Same path as src/components/brand/Logo.tsx.
const D =
  'M9 7.5h7.2c5.4 0 9.3 3.5 9.3 8.5s-3.9 8.5-9.3 8.5H9zm5.3 4.7v7.6h1.7c2.3 0 3.9-1.5 3.9-3.8s-1.6-3.8-3.9-3.8z';
const mark = (size, radius) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 32 32"><rect width="32" height="32" rx="${radius}" fill="${YELLOW}"/><path fill-rule="evenodd" fill="${INK}" d="${D}"/></svg>`;
// The highlighter stroke, same shape as the `marker` utility in src/styles/index.css.
const swipe = (w, h) =>
  `<svg width="${w}" height="${h}" viewBox="0 0 200 40" preserveAspectRatio="none" style="position:absolute;left:-14px;top:8px;z-index:-1"><path d="M3 5.6C40 2.4 92 4.8 126 2.9S180 4.4 197.6 3.2c1.6 4.6.5 9.4 1.5 14.4.7 6.3-1.2 12.6-.4 18.6-36.5 2.4-78-.8-118 1.3S24 36.6 2 38.2C.6 30.3 2.8 22 1.3 13.8Z" fill="${YELLOW}"/></svg>`;

const icon = (size, radius) =>
  `<html><body style="margin:0;background:transparent">${mark(size, radius)}</body></html>`;

const og = `<html><head>${fonts}</head><body style="margin:0">
<div style="position:relative;width:1200px;height:630px;overflow:hidden;background:${PAPER};color:${INK};font-family:'Inter',system-ui,sans-serif;
background-image:radial-gradient(rgba(22,21,15,.16) 1.5px,transparent 2px);background-size:30px 30px">
<div style="position:absolute;left:88px;top:84px;display:flex;align-items:center;gap:20px">
  ${mark(72, 7)}
  <div style="font-family:'Unbounded';font-size:44px;font-weight:700;letter-spacing:-2px">DreamTeam</div>
</div>
<div style="position:absolute;left:88px;top:226px;width:1030px;font-family:'Unbounded';font-size:82px;line-height:1.12;font-weight:600;letter-spacing:-3px">
  Group projects,<br/><span style="position:relative;display:inline-block;isolation:isolate">${swipe(822, 92)}minus the chaos</span>
</div>
<div style="position:absolute;left:92px;top:476px;width:900px;font-size:29px;line-height:1.4;color:#55524A">Board, team progress, files, chat and an AI planner for student teams. English · Русский · Қазақша</div>
</div></body></html>`;

const browser = await chromium.launch();
const shot = async (html, width, height, file, transparent = true) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(200);
  await page.screenshot({ path: path.join(pub, file), omitBackground: transparent });
  await page.close();
};
// Square (radius 0) where the platform applies its own mask; rounded for the plain 192 px icon.
await shot(icon(180, 0), 180, 180, 'apple-touch-icon.png', false);
await shot(icon(192, 7), 192, 192, 'icon-192.png');
await shot(icon(512, 0), 512, 512, 'icon-512.png', false);
await shot(og, 1200, 630, 'og.png', false);
await browser.close();
console.log('icons written to', pub);
