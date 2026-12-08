import { expect, test, type Page } from '@playwright/test';
import { api, demoUser, expectLoaded, listProjects, registerUser, setLanguage, signIn } from '../helpers';

/** Visible text, placeholders, labels and the tab title of the current page. */
async function visibleStrings(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const out: string[] = [document.title];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) {
      const parent = walker.currentNode.parentElement;
      if (!parent || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(parent.tagName)) continue;
      const text = walker.currentNode.textContent?.trim();
      if (text) out.push(text);
    }
    for (const el of document.querySelectorAll('[aria-label],[placeholder],[title]')) {
      for (const attr of ['aria-label', 'placeholder', 'title']) {
        const value = el.getAttribute(attr);
        if (value) out.push(value);
      }
    }
    return out;
  });
}

/** Owner's rule: no em or en dashes anywhere; and never a raw i18n key or a broken value. */
async function expectCleanText(page: Page, where: string) {
  const strings = await visibleStrings(page);
  const dashes = strings.filter((s) => /[—–]/.test(s));
  expect(dashes, `long dashes on ${where}`).toEqual([]);
  const rawKeys = strings.filter((s) => /^[a-z][a-zA-Z]*:[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(s));
  expect(rawKeys, `raw translation keys on ${where}`).toEqual([]);
  const broken = strings.filter((s) => /\bundefined\b|\bNaN\b|\[object |Invalid Date/.test(s));
  expect(broken, `broken values on ${where}`).toEqual([]);
}

async function open(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  await expectLoaded(page);
}

for (const lang of ['en', 'ru', 'kk'] as const) {
  test(`clean text on public pages (${lang})`, async ({ context, page }) => {
    await setLanguage(context, lang);
    for (const path of ['/', '/login', '/register', '/forgot-password', '/reset-password', '/missing']) {
      await open(page, path);
      await expectCleanText(page, `${path} (${lang})`);
      await expect(page.locator('html')).toHaveAttribute('lang', lang);
    }
  });

  test(`clean text for a brand-new account (${lang})`, async ({ context, page }) => {
    const auth = await registerUser({ language: lang });
    await signIn(context, auth, lang);
    for (const path of [
      '/app',
      '/app/projects',
      '/app/projects?new=1',
      '/app/tasks',
      '/app/teams',
      '/app/invitations',
      '/app/search?q=zz',
      '/app/settings/profile',
      '/app/settings/security',
      '/app/settings/preferences',
      '/app/portfolio',
    ]) {
      await open(page, path);
      await expectCleanText(page, `${path} (${lang})`);
    }
  });

  test(`clean text in the demo workspace (${lang})`, async ({ context, page }) => {
    test.slow();
    const auth = await demoUser(lang);
    const project = (await listProjects(auth)).find((p) => p.progress.total > 0)!;
    const teams = await api<{ id: string }[]>('/teams', { token: auth.access_token });
    await signIn(context, auth, lang);
    const base = `/app/projects/${project.id}`;
    for (const path of [
      '/app',
      '/app/projects',
      `${base}/overview`,
      `${base}/board`,
      `${base}/board?view=list`,
      `${base}/files`,
      `${base}/chat`,
      `${base}/members`,
      `${base}/ai`,
      '/app/tasks',
      `/app/teams/${teams[0].id}`,
      '/app/portfolio',
    ]) {
      await open(page, path);
      await expectCleanText(page, `${path} (${lang})`);
    }
  });
}
