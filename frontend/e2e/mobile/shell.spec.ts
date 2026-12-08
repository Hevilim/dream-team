import { expect, test } from '@playwright/test';
import { demoUser, moreButton, signIn, tabBar, topBarButtons } from '../helpers';

/**
 * The phone's Back button / swipe must close the shell overlays (menu sheet, search,
 * notifications) instead of leaving the page, and must not leave dead history entries.
 */
test.describe('Back button and shell overlays', () => {
  test.beforeEach(async ({ context, page }) => {
    await signIn(context, await demoUser());
    await page.goto('/app');
    await tabBar(page).locator('a[href="/app/projects"]').tap();
    await expect(page).toHaveURL(/\/app\/projects$/);
  });

  test('Back closes the More sheet and stays on the page', async ({ page }) => {
    await moreButton(page).tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/projects$/);
    // No dead entry: the next Back really goes to the previous page.
    await page.goBack();
    await expect(page).toHaveURL(/\/app$/);
  });

  test('a link in the More sheet replaces the sheet entry', async ({ page }) => {
    await moreButton(page).tap();
    await page.getByRole('dialog').locator('a[href="/app/settings/profile"]').tap();
    await expect(page).toHaveURL(/\/app\/settings\/profile$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/projects$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('dismissing the More sheet by tapping outside pops its history entry', async ({ page }) => {
    await moreButton(page).tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.touchscreen.tap(195, 40);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/app$/);
  });

  test('Back closes the search palette and clears the query', async ({ page }) => {
    await topBarButtons(page).first().tap();
    const input = page.getByRole('dialog').locator('input');
    await input.fill('coffee');
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/projects$/);
    await topBarButtons(page).first().tap();
    await expect(page.getByRole('dialog').locator('input')).toHaveValue('');
  });

  test('picking a search result and going Back returns to the page the search was opened on', async ({ page }) => {
    await topBarButtons(page).first().tap();
    await page.getByRole('dialog').locator('input').fill('zzqqxx');
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/app\/search\?q=zzqqxx/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/projects$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Back closes the notifications sheet; opening a notification keeps history sane', async ({ page }) => {
    await topBarButtons(page).last().tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(/\/app\/projects$/);

    await topBarButtons(page).last().tap();
    await page.getByRole('dialog').locator('li button').first().tap();
    await expect(page).toHaveURL(/\/board\?task=/);
    await page.goBack();
    await expect(page).toHaveURL(/\/app\/projects$/);
  });
});

test('logging out from the More sheet lands on the landing page without a failed token refresh', async ({
  context,
  page,
}) => {
  await signIn(context, await demoUser());
  const refreshCalls: number[] = [];
  page.on('response', (res) => {
    if (res.url().includes('/auth/refresh')) refreshCalls.push(res.status());
  });
  await page.goto('/app');
  await moreButton(page).tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Log out' }).tap();
  await expect(page).toHaveURL(/\/$/);
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.waitForTimeout(1500);
  expect(refreshCalls).toEqual([]);
  // The app area is closed again.
  await page.goto('/app/projects');
  await expect(page).toHaveURL(/\/login$/);
});
