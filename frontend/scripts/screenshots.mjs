// Visual smoke test: screenshots of the public pages in every language / theme / width.
// Usage: npm run dev (in another terminal), then: node scripts/screenshots.mjs [outDir] [filter]
import { chromium } from 'playwright';
import fs from 'node:fs';

const out = process.argv[2] ?? 'screenshots';
const filter = process.argv[3] ?? '';
const base = process.env.BASE_URL ?? 'http://localhost:5173';
fs.mkdirSync(out, { recursive: true });

const viewports = { desktop: { width: 1440, height: 900 }, mobile: { width: 390, height: 844 }, small: { width: 360, height: 720 } };
const browser = await chromium.launch();
const problems = [];

async function open({ lang = 'en', theme = 'light', vp = 'desktop', storage = {} }) {
  const context = await browser.newContext({
    viewport: viewports[vp],
    deviceScaleFactor: vp === 'desktop' ? 1 : 2,
    hasTouch: vp !== 'desktop',
    isMobile: vp !== 'desktop',
    locale: 'en-US',
    reducedMotion: 'reduce',
  });
  await context.addInitScript(
    ([l, t, extra]) => {
      localStorage.setItem('dt.lang', l);
      localStorage.setItem('dt.theme', t);
      for (const [k, v] of Object.entries(extra)) localStorage.setItem(k, v);
    },
    [lang, theme, storage],
  );
  const page = await context.newPage();
  page.on('console', (m) => m.type() === 'error' && problems.push(`[console] ${m.text().slice(0, 200)}`));
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message.slice(0, 200)}`));
  return { context, page };
}

async function checkOverflow(page, name) {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  if (over > 1) problems.push(`[overflow] ${name}: page is ${over}px wider than the viewport`);
}

async function shot(name, url, opts = {}, { fullPage = true, before } = {}) {
  if (filter && !name.includes(filter)) return;
  const { context, page } = await open(opts);
  await page.goto(base + url, { waitUntil: 'networkidle' });
  await page.waitForTimeout(250);
  if (before) await before(page);
  await checkOverflow(page, name);
  await page.screenshot({ path: `${out}/${name}.png`, fullPage });
  await context.close();
  console.log('✓', name);
}

for (const lang of ['en', 'ru', 'kk']) {
  await shot(`landing-desktop-light-${lang}`, '/', { lang });
  await shot(`landing-mobile-light-${lang}`, '/', { lang, vp: 'mobile' });
  await shot(`login-mobile-${lang}`, '/login', { lang, vp: 'small' });
  await shot(`register-desktop-${lang}`, '/register', { lang }, { fullPage: false });
}
await shot('landing-desktop-dark-ru', '/', { lang: 'ru', theme: 'dark' });
await shot('landing-mobile-dark-kk', '/', { lang: 'kk', theme: 'dark', vp: 'mobile' });
await shot('landing-small-kk', '/', { lang: 'kk', vp: 'small' });
await shot('login-desktop-en', '/login', {}, { fullPage: false });
await shot('login-desktop-dark-kk', '/login', { lang: 'kk', theme: 'dark' }, { fullPage: false });
await shot('register-mobile-errors-ru', '/register', { lang: 'ru', vp: 'small' }, {
  before: async (page) => {
    await page.fill('input[name=username]', 'a!');
    await page.fill('input[name=email]', 'nope');
    await page.fill('input[name=password]', 'short');
    await page.click('button[type=submit]');
    await page.waitForTimeout(200);
  },
});
await shot('forgot-mobile-kk', '/forgot-password', { lang: 'kk', vp: 'small' });
await shot('reset-desktop-ru', '/reset-password?token=abc', { lang: 'ru' }, { fullPage: false });
await shot('reset-missing-token-en', '/reset-password', {}, { fullPage: false });
await shot('404-guest-kk', '/nope', { lang: 'kk' }, { fullPage: false });
await shot('kitchen-sink-light', '/kitchen-sink', {});
await shot('kitchen-sink-dark', '/kitchen-sink', { theme: 'dark' });
await shot('kitchen-sink-mobile-dark', '/kitchen-sink', { theme: 'dark', vp: 'small' });

await browser.close();
if (problems.length) {
  console.log('\nProblems:\n' + [...new Set(problems)].join('\n'));
  process.exitCode = 1;
}
