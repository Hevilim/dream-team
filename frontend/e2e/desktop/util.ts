import fs from 'node:fs';
import path from 'node:path';
import { expect, type Browser, type Page } from '@playwright/test';
import { api, signIn, type Auth } from '../helpers';

export interface TaskLite {
  id: string;
  title: string;
  status: string;
}

export const addMember = (owner: Auth, projectId: string, userId: string) =>
  api(`/projects/${projectId}/members`, { token: owner.access_token, body: { user_id: userId } });

export const createTask = (owner: Auth, projectId: string, body: Record<string, unknown>) =>
  api<TaskLite>(`/projects/${projectId}/tasks`, { token: owner.access_token, body });

/**
 * A logged-in page in its own browser context (= another person or another device).
 * Each context gets a session of its own: the app rotates refresh tokens, so two contexts
 * must not share one.
 */
export async function openAs(browser: Browser, auth: Auth, url: string): Promise<Page> {
  const context = await browser.newContext();
  await signIn(context, auth, 'en');
  const page = await context.newPage();
  await page.goto(url);
  return page;
}

export const toast = (page: Page, text: string | RegExp) =>
  page.locator('[data-sonner-toast]').filter({ hasText: text }).first();

export const bell = (page: Page) => page.getByRole('button', { name: /notification/i }).first();

/** Fails the test on uncaught exceptions in the page (React crashes, broken handlers). */
export function failOnPageErrors(page: Page): void {
  page.on('pageerror', (error) => {
    expect.soft(error.message, 'uncaught exception in the page').toBe('');
  });
}

/** Admin credentials of the dev backend (`backend/.env`), or `null` when unavailable. */
export function adminCredentials(): { identifier: string; password: string } | null {
  if (process.env.E2E_ADMIN_USER && process.env.E2E_ADMIN_PASSWORD)
    return { identifier: process.env.E2E_ADMIN_USER, password: process.env.E2E_ADMIN_PASSWORD };
  try {
    const env = fs.readFileSync(path.resolve(process.cwd(), '../backend/.env'), 'utf8');
    const read = (key: string) => new RegExp(`^${key}=(.*)$`, 'm').exec(env)?.[1]?.trim();
    const identifier = read('ADMIN_USERNAME');
    const password = read('ADMIN_PASSWORD');
    return identifier && password ? { identifier, password } : null;
  } catch {
    return null;
  }
}

export const loginApi = (identifier: string, password: string) =>
  api<Auth>('/auth/login', { body: { identifier, password } });
