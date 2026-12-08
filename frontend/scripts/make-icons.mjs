// Renders the PNG app icons and the Open Graph image from inline SVG/HTML.
// Usage: node scripts/make-icons.mjs   (needs `npx playwright install chromium` once)
import { chromium } from 'playwright';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const pub = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../public');
const STAR = 'M12 3 14.47 8.6 20.56 9.22 15.99 13.3 17.29 19.28 12 16.2 6.71 19.28 8.01 13.3 3.44 9.22 9.53 8.6Z';
const star = (size, extra = '') =>
  `<svg width="${size}" height="${size}" viewBox="0 0 24 24" ${extra}><path d="${STAR}" fill="#FFD24A" stroke="#FFD24A" stroke-width="2.4" stroke-linejoin="round"/></svg>`;

const icon = (size, radius) => `<html><body style="margin:0;background:transparent">
<div style="width:${size}px;height:${size}px;border-radius:${radius}px;background:linear-gradient(160deg,#6D3BF5,#4A17B8);display:flex;align-items:center;justify-content:center">
${star(Math.round(size * 0.62))}</div></body></html>`;

const dots = Array.from({ length: 70 }, (_, i) => {
  const r = (n) => ((Math.sin(i * 12.9898 + n * 78.233) * 43758.5453) % 1 + 1) % 1;
  return `<circle cx="${(r(1) * 1200).toFixed(0)}" cy="${(r(2) * 630).toFixed(0)}" r="${(0.8 + r(3) * 1.6).toFixed(1)}" fill="#fff" opacity="${(0.25 + r(4) * 0.6).toFixed(2)}"/>`;
}).join('');

const og = `<html><body style="margin:0">
<div style="position:relative;width:1200px;height:630px;overflow:hidden;font-family:'Onest Variable','Inter Variable',system-ui,sans-serif;
background:radial-gradient(120% 80% at 80% -10%,#5B0E8C 0%,transparent 55%),radial-gradient(90% 70% at 0% 100%,#3D0F78 0%,transparent 60%),linear-gradient(180deg,#2A0A5E,#12052B)">
<svg width="1200" height="630" style="position:absolute;inset:0">${dots}</svg>
<div style="position:absolute;left:88px;top:150px;display:flex;align-items:center;gap:22px">
  ${star(84)}
  <div style="font-size:76px;font-weight:700;letter-spacing:-2px;color:#fff">Dream<span style="color:#FFD24A">Team</span></div>
</div>
<div style="position:absolute;left:92px;top:290px;width:900px;font-size:44px;line-height:1.2;font-weight:600;letter-spacing:-0.5px;color:#fff">Group projects, minus the chaos</div>
<div style="position:absolute;left:92px;top:420px;width:860px;font-size:27px;line-height:1.4;color:rgba(255,255,255,.75);font-family:'Inter Variable',system-ui,sans-serif">Board, team progress, files, chat and an AI planner for student teams. English · Русский · Қазақша</div>
</div></body></html>`;

const browser = await chromium.launch();
const shot = async (html, width, height, file, transparent = true) => {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  await page.setContent(html);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(pub, file), omitBackground: transparent });
  await page.close();
};
await shot(icon(180, 0), 180, 180, 'apple-touch-icon.png', false);
await shot(icon(192, 44), 192, 192, 'icon-192.png');
await shot(icon(512, 0), 512, 512, 'icon-512.png', false);
await shot(og, 1200, 630, 'og.png', false);
await browser.close();
console.log('icons written to', pub);
