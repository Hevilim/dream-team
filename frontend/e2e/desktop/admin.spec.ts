import { expect, test } from '@playwright/test';
import { api, registerUser, signIn, type Auth } from '../helpers';
import { adminCredentials, loginApi, toast } from './util';

const credentials = adminCredentials();

test.describe('admin section', () => {
  test.skip(!credentials, 'admin credentials not available (backend/.env or E2E_ADMIN_*)');
  let admin: Auth;

  test.beforeAll(async () => {
    if (credentials) admin = await loginApi(credentials.identifier, credentials.password);
  });

  test.beforeEach(async ({ context }) => {
    // A session of its own per test: refresh tokens are single-use.
    if (credentials) await signIn(context, await loginApi(credentials.identifier, credentials.password), 'en');
  });

  test('a page number past the end lands on the last page', async ({ page }) => {
    // Regression: `?page=9999` showed "No users yet" and a range like "199,961-186 of 186".
    await page.goto('/app/admin/users?page=9999');
    await expect(page).not.toHaveURL(/page=9999/);
    await expect(page.getByText('No users yet')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Next page' })).toBeDisabled();
    await expect(page.getByRole('button', { name: /^Actions for/ }).first()).toBeVisible();
  });

  test('role change, deactivation and the activity log (AC-30, AC-32, AC-33)', async ({ page }) => {
    const target = await registerUser({ full_name: 'Role Target' });
    await page.goto(`/app/admin/users?q=${target.user.username}`);
    const actions = page.getByRole('button', { name: 'Actions for Role Target' });
    await actions.click();
    await page.getByRole('menuitem', { name: 'Change role' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByText('Manager', { exact: true }).click();
    await dialog.getByRole('button').last().click();
    await expect(toast(page, /Role Target is now: Manager/)).toBeVisible();
    await expect(actions).toBeFocused();

    await actions.click();
    await page.getByRole('menuitem', { name: 'Deactivate' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Deactivate' }).click();
    await expect(toast(page, /was deactivated/)).toBeVisible();
    await expect(page.getByRole('main').getByText('Deactivated').first()).toBeVisible();

    await page.goto('/app/admin/logs?action=admin.user_role_changed');
    await expect(page.getByRole('main').getByText(target.user.username).first()).toBeVisible();

    await page.goto('/app/admin/logs?q=no-such-entry-zzz');
    await expect(page.getByText('No entries match')).toBeVisible();

    await api(`/admin/users/${target.user.id}`, { method: 'DELETE', token: admin.access_token });
  });
});
