import { expect, test } from '@playwright/test';
import { createProject, registerUser, signIn, type Auth } from '../helpers';

/** AC-44: a failing API never leaves a blank or technical screen, and retry works. */
let user: Auth;
let projectId = '';

test.beforeAll(async () => {
  user = await registerUser();
  projectId = (await createProject(user, 'Error project')).id;
});

test.beforeEach(async ({ context }) => {
  await signIn(context, user, 'en');
});

test('500 with a technical body shows a friendly error and recovers on retry', async ({ page }) => {
  let failing = true;
  await page.route('**/api/v1/projects?*', (route) =>
    failing
      ? route.fulfill({
          status: 500,
          contentType: 'text/html',
          body: 'Traceback (most recent call last): psycopg2.OperationalError SELECT * FROM users',
        })
      : route.continue(),
  );
  await page.goto('/app/projects');
  const main = page.getByRole('main');
  await expect(main.getByText("Couldn't load this")).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('body')).not.toContainText(/Traceback|psycopg|SELECT|500/);
  failing = false;
  await main.getByRole('button', { name: 'Try again' }).click();
  await expect(main.getByText('Error project')).toBeVisible();
});

test('offline: the project page says there is no connection and reloads', async ({ page }) => {
  let offline = true;
  await page.route('**/api/v1/projects/**', (route) =>
    offline ? route.abort('internetdisconnected') : route.continue(),
  );
  await page.goto(`/app/projects/${projectId}/overview`);
  await expect(page.getByText(/No connection to the server/)).toBeVisible({ timeout: 20_000 });
  await expect(page.getByText('500')).toHaveCount(0);
  offline = false;
  await page.getByRole('button', { name: 'Reload the page' }).click();
  await expect(page.getByRole('heading', { name: 'Error project' })).toBeVisible();
});

test('a failed save keeps the dialog open and says why', async ({ page }) => {
  await page.route('**/api/v1/projects', (route) =>
    route.request().method() === 'POST' ? route.abort('internetdisconnected') : route.continue(),
  );
  await page.goto('/app/projects?new=1');
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[name=name]').fill('Will not be saved');
  await page.keyboard.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText(/No connection/);
  await expect(dialog.locator('input[name=name]')).toHaveValue('Will not be saved');
});
