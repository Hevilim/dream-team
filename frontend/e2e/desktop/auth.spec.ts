import { expect, test } from '@playwright/test';
import { registerUser } from '../helpers';
import { toast } from './util';

/**
 * Regression: the success toasts of register / login were set as per-call `mutate` callbacks
 * and were dropped because the route guard unmounts the page as soon as the session is stored
 * (AC-01 asks for a registration success message).
 */
test('registration shows a success message and opens the app @cross', async ({ page }) => {
  const name = `e2e_ui_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await page.goto('/register');
  await page.fill('input[name=username]', name);
  await page.fill('input[name=email]', `${name}@example.com`);
  await page.fill('input[name=password]', 'Passw0rd123');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/app$/);
  await expect(toast(page, /Account created/)).toBeVisible();
});

test.describe('existing account', () => {
  let username = '';
  test.beforeAll(async () => {
    username = (await registerUser()).user.username;
  });

  test('login returns to the requested page and greets the user @cross', async ({ page }) => {
    await page.goto('/app/settings/security?from=test');
    await expect(page).toHaveURL(/\/login$/);
    await page.fill('input[name=identifier]', username);
    await page.fill('input[name=password]', 'Passw0rd123');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app\/settings\/security\?from=test$/);
    await expect(toast(page, /Welcome back/)).toBeVisible();

    // A logged-in user has nothing to do on the guest pages.
    await page.goto('/login');
    await expect(page).toHaveURL(/\/app$/);
    await page.goto('/');
    await expect(page).toHaveURL(/\/app$/);
  });

  test('wrong password is rejected with a readable message', async ({ page }) => {
    await page.goto('/login');
    await page.fill('input[name=identifier]', username);
    await page.fill('input[name=password]', 'Wrong-pass-1');
    await page.keyboard.press('Enter');
    await expect(page.getByRole('alert')).toContainText('Wrong email, username or password');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('input[name=password]')).toBeFocused();
  });
});

test('corrupted session data in localStorage does not crash the app', async ({ page }) => {
  await page.goto('/login');
  for (const value of [
    '{not json',
    '{"accessToken":123,"refreshToken":[],"user":"x"}',
    '{"accessToken":"a.b.c","refreshToken":"nope","expiresAt":0,"user":"x"}',
  ]) {
    await page.evaluate((v) => localStorage.setItem('dt.auth', v), value);
    await page.goto('/app/projects');
    await expect(page).toHaveURL(/\/login$/);
    await expect(page.locator('input[name=identifier]')).toBeVisible();
  }
});

test('the language button name contains its visible text', async ({ page }) => {
  await page.goto('/login');
  const button = page.getByRole('button', { name: /Change language/ });
  await expect(button).toHaveText('EN');
  await expect(button).toHaveAccessibleName(/EN/);
  await button.click();
  await page.getByRole('menuitemcheckbox', { name: 'Русский' }).click();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', 'ru');
  await expect(page.getByRole('button', { name: /RU/ })).toBeVisible();
});
