import { expect, test } from '@playwright/test';
import { createProject, registerUser, signIn, type Auth } from '../helpers';
import { createTask } from './util';

/**
 * Regression (NFR-18): dialogs are opened by state, not by a Radix trigger, so closing one
 * used to drop the focus on <body>. It has to return to whatever opened the dialog.
 */
let user: Auth;
let projectId = '';

test.beforeAll(async () => {
  user = await registerUser();
  projectId = (await createProject(user, 'Focus project')).id;
  await createTask(user, projectId, { title: 'Focus task' });
});

test.beforeEach(async ({ context }) => {
  await signIn(context, user, 'en');
});

test('a dialog opened from a button gives the focus back', async ({ page }) => {
  await page.goto('/app/projects');
  const button = page.getByRole('button', { name: 'New project' }).first();
  await button.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('dialog')).toBeVisible();
  await expect(page.locator('input[name=name]')).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(button).toBeFocused();
});

test('a dialog opened from a menu gives the focus back to the menu button', async ({ page }) => {
  await page.goto(`/app/projects/${projectId}/board`);
  const menu = page.getByRole('button', { name: /^Actions for Focus project/ });
  await menu.focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Edit project' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(menu).toBeFocused();
});

test('the task drawer gives the focus back to the card; Back closes it', async ({ page }) => {
  await page.goto(`/app/projects/${projectId}/board`);
  const card = page.locator('[data-task-id]').filter({ hasText: 'Focus task' });
  await card.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\?task=/);
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page).not.toHaveURL(/\?task=/);
  await expect(card).toBeFocused();

  await card.click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goForward();
  await expect(page.getByRole('dialog')).toBeVisible();
});

test('Escape closes only the top layer', async ({ page }) => {
  await page.goto(`/app/projects/${projectId}/board`);
  await page.locator('[data-task-id]').filter({ hasText: 'Focus task' }).click();
  const drawer = page.getByRole('dialog');
  await drawer.getByRole('button', { name: 'Delete task' }).click();
  await expect(page.getByText('Delete this task?').first()).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByText('Delete this task?')).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Delete task' })).toBeVisible();
  await expect(drawer.getByRole('button', { name: 'Delete task' })).toBeFocused();
  // The focused button may show its tooltip, which takes one Escape of its own.
  await expect(async () => {
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0, { timeout: 1000 });
  }).toPass();
});
