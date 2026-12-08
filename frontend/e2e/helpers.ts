import { expect, type BrowserContext, type Page } from '@playwright/test';

/** Backend the tests create their data on (the dev server proxies the app's own calls). */
export const API = process.env.E2E_API_URL ?? 'http://localhost:8000/api/v1';

export interface Auth {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  user: { id: string; username: string; role: string; language: string };
}

export async function api<T = unknown>(
  path: string,
  opts: { method?: string; body?: unknown; token?: string } = {},
): Promise<T> {
  const res = await fetch(API + path, {
    method: opts.method ?? (opts.body ? 'POST' : 'GET'),
    headers: {
      ...(opts.body ? { 'Content-Type': 'application/json' } : {}),
      ...(opts.token ? { Authorization: `Bearer ${opts.token}` } : {}),
    },
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${opts.method ?? 'GET'} ${path} -> ${res.status} ${text.slice(0, 200)}`);
  return (text ? JSON.parse(text) : undefined) as T;
}

let counter = 0;
/** A brand-new account with no data. */
export async function registerUser(extra: Record<string, unknown> = {}): Promise<Auth> {
  const name = `e2e_${Date.now().toString(36)}${process.pid.toString(36)}${counter++}`;
  return api<Auth>('/auth/register', {
    body: {
      email: `${name}@example.com`,
      username: name,
      password: 'Passw0rd123',
      full_name: 'E2E Tester',
      ...extra,
    },
  });
}

/** A sandbox manager account with two sample projects, a team and a notification. */
export const demoUser = (language = 'en') => api<Auth>('/auth/demo', { body: { language } });

export interface ProjectLite {
  id: string;
  name: string;
  progress: { total: number };
}
export const listProjects = (auth: Auth) => api<ProjectLite[]>('/projects', { token: auth.access_token });

export function createProject(auth: Auth, name = 'E2E project') {
  const today = new Date().toISOString().slice(0, 10);
  return api<ProjectLite>('/projects', {
    token: auth.access_token,
    body: { name, start_date: today, deadline: today },
  });
}

/** Log the browser context in (and pick the interface language) before the first page load. */
export async function signIn(context: BrowserContext, auth: Auth, lang?: string): Promise<void> {
  await context.addInitScript(
    ([session, language]) => {
      if (sessionStorage.getItem('e2e.seeded')) return;
      sessionStorage.setItem('e2e.seeded', '1');
      if (session) localStorage.setItem('dt.auth', session);
      if (language) localStorage.setItem('dt.lang', language);
    },
    [
      JSON.stringify({
        accessToken: auth.access_token,
        refreshToken: auth.refresh_token,
        expiresAt: Date.now() + auth.expires_in * 1000,
        user: auth.user,
      }),
      lang ?? null,
    ] as const,
  );
}

export async function setLanguage(context: BrowserContext, lang: string): Promise<void> {
  await context.addInitScript((language) => {
    if (!localStorage.getItem('dt.lang')) localStorage.setItem('dt.lang', language);
  }, lang);
}

/** The page must not scroll sideways and nothing may stick out of the phone's viewport. */
export async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const width = page.viewportSize()?.width ?? 390;
  const scrollWidth = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(scrollWidth, `page is ${scrollWidth}px wide on a ${width}px screen`).toBeLessThanOrEqual(width + 1);
}

/** Bottom tab bar of the phone layout. */
export const tabBar = (page: Page) => page.locator('nav.fixed');
export const moreButton = (page: Page) => tabBar(page).locator('button[aria-haspopup=dialog]');
/** Search and notification buttons of the sticky top bar (phone layout). */
export const topBarButtons = (page: Page) => page.locator('header.sticky button:visible');

/** Wait until skeletons are gone. */
export async function expectLoaded(page: Page): Promise<void> {
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
}
