// End-to-end smoke test against a running backend (http://localhost:8000) and dev server.
// Covers: register, language persistence, search palette, notifications, logout, login errors,
// token refresh, the demo flow, role guard, 404 and the WebSocket connection.
// Usage: node scripts/e2e-smoke.mjs [outDir]
import { chromium } from 'playwright';
import fs from 'node:fs';

const out = process.argv[2] ?? 'screenshots';
const base = process.env.BASE_URL ?? 'http://localhost:5173';
const api = process.env.API_URL ?? 'http://localhost:8000/api/v1';
fs.mkdirSync(out, { recursive: true });

const results = [];
const problems = [];
const ok = (name, pass, extra = '') => {
  results.push(`${pass ? 'PASS' : 'FAIL'}  ${name}${extra ? ' — ' + extra : ''}`);
  console.log(results[results.length - 1]);
  if (!pass) process.exitCode = 1;
};
const browser = await chromium.launch();

function watch(page) {
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(`[console] ${m.text().slice(0, 240)}`);
  });
  page.on('pageerror', (e) => problems.push(`[pageerror] ${e.message.slice(0, 240)}`));
}
const overflow = async (page, name) => {
  const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  ok(`no horizontal overflow: ${name}`, over <= 1, over > 1 ? `${over}px` : '');
};
const authState = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('dt.auth') ?? 'null'));

/* ------------------------------------------------------------------ desktop */
{
  const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  const page = await context.newPage();
  watch(page);
  const sockets = [];
  page.on('websocket', (ws) => {
    const rec = { url: ws.url(), frames: 0, closed: false };
    sockets.push(rec);
    ws.on('framereceived', () => rec.frames++);
    ws.on('close', () => (rec.closed = true));
  });

  const uname = `e2e_${Date.now().toString(36)}`;
  const password = 'Passw0rd123';

  // Register (AC-01)
  await page.goto(base + '/register', { waitUntil: 'networkidle' });
  await page.fill('input[name=full_name]', 'Әлия Тестова');
  await page.fill('input[name=username]', uname);
  await page.fill('input[name=email]', `${uname}@example.com`);
  await page.fill('input[name=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL('**/app', { timeout: 15000 }).catch(() => undefined);
  ok('register → redirected to /app', page.url().endsWith('/app'), page.url());
  await page.waitForTimeout(1200);
  await page.screenshot({ path: `${out}/app-desktop-light-en.png` });
  ok('websocket opened', sockets.some((s) => s.url.includes('/ws?token=')), sockets.map((s) => s.url.split('?')[0]).join(','));

  // Duplicate registration → field error (AC-01)
  {
    const ctx2 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
    const p2 = await ctx2.newPage();
    await p2.goto(base + '/register', { waitUntil: 'networkidle' });
    await p2.fill('input[name=username]', uname);
    await p2.fill('input[name=email]', `${uname}@example.com`);
    await p2.fill('input[name=password]', password);
    await p2.click('button[type=submit]');
    await p2.waitForSelector('[role=alert]', { timeout: 8000 }).catch(() => undefined);
    const text = (await p2.locator('[role=alert]').allTextContents()).join(' | ');
    ok('duplicate registration shows a translated error', /already/i.test(text), text);
    await p2.screenshot({ path: `${out}/register-duplicate-en.png` });
    await ctx2.close();
  }

  // Language switch persists to the profile (AC-03 / AC-18)
  await page.getByRole('button', { name: /Change language/ }).click();
  await page.getByRole('menuitemradio', { name: 'Русский' }).click();
  await page.waitForTimeout(800);
  const afterLang = await authState(page);
  const me = await (await fetch(api + '/users/me', { headers: { Authorization: `Bearer ${afterLang.accessToken}` } })).json();
  ok('language switch saved to profile', me.language === 'ru', `server language=${me.language}`);
  ok('<html lang> updated', (await page.evaluate(() => document.documentElement.lang)) === 'ru');
  ok('UI switched to Russian', (await page.locator('nav').first().innerText()).includes('Проекты'));

  // Search palette (Ctrl+K)
  await page.keyboard.press('Control+k');
  await page.waitForSelector('[role=combobox]');
  await page.screenshot({ path: `${out}/palette-empty-ru.png` });
  await page.keyboard.type('zzzzqqq');
  await page.waitForTimeout(900);
  await page.screenshot({ path: `${out}/palette-noresults-ru.png` });
  ok('palette shows the no-results state', await page.getByText('ничего не найдено').isVisible().catch(() => false));
  await page.keyboard.press('Escape');

  // Notifications popover
  await page.getByRole('button', { name: /Уведомления|уведомлен/ }).first().click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/notifications-empty-ru.png` });
  await page.keyboard.press('Escape');

  // Dark theme + collapsed sidebar
  await page.getByRole('button', { name: 'Сменить тему' }).click();
  await page.getByRole('menuitemradio', { name: 'Тёмная' }).click();
  await page.getByRole('button', { name: 'Свернуть меню' }).click();
  await page.waitForTimeout(400);
  await page.screenshot({ path: `${out}/app-desktop-dark-ru-collapsed.png` });
  await page.getByRole('button', { name: 'Развернуть меню' }).click();

  // Role guard (AC-39): a member opening /app/admin and /app/portfolio
  await page.goto(base + '/app/admin/users', { waitUntil: 'networkidle' });
  ok('member sees 403 on /app/admin', await page.getByText('403').isVisible().catch(() => false));
  await page.screenshot({ path: `${out}/403-dark-ru.png` });
  await page.goto(base + '/app/does-not-exist', { waitUntil: 'networkidle' });
  ok('unknown route shows 404 inside the shell', await page.getByText('404').isVisible().catch(() => false));
  await page.goto(base + '/app/projects/00000000-0000-0000-0000-000000000000/board', { waitUntil: 'networkidle' });
  await page.waitForTimeout(500);
  ok('inaccessible project shows 404', await page.getByText('404').isVisible().catch(() => false));
  await page.goto(base + '/app/settings/preferences', { waitUntil: 'networkidle' });
  await page.screenshot({ path: `${out}/settings-preferences-dark-ru.png` });

  // Token refresh: break the access token, reload → the client refreshes and stays logged in
  const before = await authState(page);
  await page.evaluate(() => {
    const a = JSON.parse(localStorage.getItem('dt.auth'));
    a.accessToken = a.accessToken.slice(0, -6) + 'broken';
    localStorage.setItem('dt.auth', JSON.stringify(a));
  });
  await page.goto(base + '/app', { waitUntil: 'networkidle' });
  await page.waitForTimeout(1500);
  const after = await authState(page);
  ok('401 → single refresh → still logged in', Boolean(after) && after.refreshToken !== before.refreshToken && page.url().endsWith('/app'), after ? 'token rotated' : 'logged out');
  const wsAfter = sockets.filter((s) => !s.closed);
  ok('websocket reconnected after re-auth', wsAfter.length >= 1, `${sockets.length} socket(s), ${wsAfter.length} open`);

  // Logout
  await page.getByRole('button', { name: 'Меню аккаунта' }).click();
  await page.getByRole('menuitem', { name: 'Выйти' }).click();
  await page.waitForURL(base + '/', { timeout: 8000 }).catch(() => undefined);
  ok('logout → landing', new URL(page.url()).pathname === '/' && (await authState(page)) === null);
  await page.goto(base + '/app/projects', { waitUntil: 'networkidle' });
  ok('guest is redirected from /app to /login', page.url().includes('/login'));

  // Login: wrong password → error; right password → back to the page they wanted (AC-02)
  await page.fill('input[name=identifier]', uname);
  await page.fill('input[name=password]', 'wrong-password1');
  await page.click('button[type=submit]');
  await page.waitForSelector('[role=alert]');
  ok('wrong password shows a translated error', (await page.locator('[role=alert]').first().innerText()).includes('Неверн'));
  await page.screenshot({ path: `${out}/login-error-dark-ru.png` });
  await page.fill('input[name=password]', password);
  await page.click('button[type=submit]');
  await page.waitForURL('**/app/projects', { timeout: 10000 }).catch(() => undefined);
  ok('login → returns to the requested page', page.url().endsWith('/app/projects'), page.url());

  // Forgot password (always succeeds)
  const ctx3 = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US' });
  const p3 = await ctx3.newPage();
  await p3.goto(base + '/forgot-password', { waitUntil: 'networkidle' });
  await p3.fill('input[name=email]', `${uname}@example.com`);
  await p3.click('button[type=submit]');
  await p3.waitForTimeout(1200);
  ok('forgot password shows the confirmation', await p3.getByText('Check your inbox').isVisible().catch(() => false));
  await p3.screenshot({ path: `${out}/forgot-sent-en.png` });
  await p3.goto(base + '/reset-password?token=not-a-real-token', { waitUntil: 'networkidle' });
  await p3.fill('input[name=new_password]', 'Passw0rd456');
  await p3.fill('input[name=confirm]', 'Passw0rd456');
  await p3.click('button[type=submit]');
  await p3.waitForSelector('[role=alert]', { timeout: 8000 }).catch(() => undefined);
  const resetText = (await p3.locator('[role=alert]').allTextContents()).join(' | ');
  ok('reset with a bad token shows an understandable error', resetText.length > 0, resetText);
  await p3.screenshot({ path: `${out}/reset-bad-token-en.png` });
  await ctx3.close();
  await context.close();
}

/* ------------------------------------------------------------------ mobile demo */
{
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true, locale: 'kk-KZ', reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  watch(page);
  await page.goto(base + '/', { waitUntil: 'networkidle' });
  ok('browser language kk is detected', (await page.evaluate(() => document.documentElement.lang)) === 'kk');
  await page.getByRole('button', { name: /Демоны көру/ }).first().click();
  await page.waitForURL('**/app', { timeout: 30000 }).catch(() => undefined);
  ok('demo → straight into the app', page.url().endsWith('/app'), page.url());
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${out}/app-mobile-light-kk.png` });
  await overflow(page, 'app home (390)');

  const state = await authState(page);
  const headers = { Authorization: `Bearer ${state.accessToken}` };
  const projects = await (await fetch(api + '/projects', { headers })).json();
  ok('demo workspace has projects', Array.isArray(projects) && projects.length > 0, `${projects.length ?? 0}`);

  // Notifications sheet + more sheet
  await page.getByRole('button', { name: /хабарландыру/i }).first().click();
  await page.waitForTimeout(700);
  await page.screenshot({ path: `${out}/notifications-mobile-kk.png` });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: 'Тағы' }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: `${out}/more-sheet-mobile-kk.png` });
  await page.getByRole('radio', { name: 'Қараңғы' }).click();
  await page.keyboard.press('Escape');
  await page.waitForTimeout(300);

  if (projects[0]) {
    await page.goto(`${base}/app/projects/${projects[0].id}`, { waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${out}/project-mobile-dark-kk.png` });
    await overflow(page, 'project workspace (390)');
    ok('project index redirects to overview', page.url().endsWith('/overview'));

    // Search with real data
    await page.getByRole('button', { name: 'Іздеуді ашу' }).click();
    await page.keyboard.type(projects[0].name.slice(0, 4));
    await page.waitForTimeout(1000);
    await page.screenshot({ path: `${out}/palette-results-mobile-dark-kk.png` });
    ok('palette lists results', (await page.locator('[role=option]').count()) > 0);
    await page.keyboard.press('Escape');
  }
  await page.setViewportSize({ width: 360, height: 720 });
  await page.goto(base + '/app/portfolio', { waitUntil: 'networkidle' });
  ok('demo manager may open /app/portfolio', !(await page.getByText('403').isVisible().catch(() => false)));
  await overflow(page, 'portfolio (360)');
  await page.screenshot({ path: `${out}/portfolio-small-dark-kk.png` });
  await context.close();

  // Desktop view of the same demo account with data in the sidebar
  const desk = await browser.newContext({ viewport: { width: 1440, height: 900 }, locale: 'en-US', reducedMotion: 'reduce' });
  await desk.addInitScript((auth) => {
    if (!localStorage.getItem('dt.auth')) localStorage.setItem('dt.auth', auth);
    localStorage.setItem('dt.theme', 'light');
  }, JSON.stringify(await (async () => {
    // A second session for the same user would need a login; reuse the tokens by refreshing once.
    const res = await fetch(api + '/auth/refresh', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ refresh_token: state.refreshToken }) });
    const a = await res.json();
    return { accessToken: a.access_token, refreshToken: a.refresh_token, expiresAt: Date.now() + a.expires_in * 1000, user: a.user };
  })()));
  const dp = await desk.newPage();
  watch(dp);
  await dp.goto(`${base}/app/projects/${projects[0]?.id ?? 'x'}/board`, { waitUntil: 'networkidle' });
  await dp.waitForTimeout(800);
  await dp.screenshot({ path: `${out}/project-desktop-demo.png` });
  await dp.locator('header button[aria-haspopup=dialog]').first().click();
  await dp.waitForTimeout(700);
  await dp.screenshot({ path: `${out}/notifications-desktop-demo.png` });
  await dp.keyboard.press('Escape');
  await dp.keyboard.press('Control+k');
  await dp.keyboard.type((projects[0]?.name ?? 'ab').slice(0, 3));
  await dp.waitForTimeout(1000);
  await dp.screenshot({ path: `${out}/palette-results-desktop-demo.png` });
  await desk.close();
}

await browser.close();
console.log(`\n${results.filter((r) => r.startsWith('PASS')).length}/${results.length} checks passed`);
if (problems.length) console.log('\nBrowser problems:\n' + [...new Set(problems)].join('\n'));
