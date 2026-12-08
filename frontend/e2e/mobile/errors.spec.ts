import { expect, test } from '@playwright/test';
import { demoUser, moreButton, registerUser, setLanguage, signIn, tabBar } from '../helpers';

test('a malformed project id shows the 404 page, not "Something went wrong"', async ({ context, page }) => {
  await signIn(context, await registerUser());
  await page.goto('/app/projects/not-a-uuid/board');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  // The shell stays, so the user has a way out.
  await expect(tabBar(page)).toBeVisible();
});

test('unknown routes show the 404 page for guests and members', async ({ context, page }) => {
  await page.goto('/definitely/not/here');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await signIn(context, await registerUser());
  await page.goto('/app/nope');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('dashboard: a failing projects request ends in an error with Retry, not endless skeletons', async ({
  context,
  page,
}) => {
  await signIn(context, await demoUser());
  let fail = true;
  await page.route(/\/api\/v1\/projects(\?.*)?$/, (route) =>
    fail && route.request().method() === 'GET'
      ? route.fulfill({ status: 500, contentType: 'text/html', body: '<h1>Internal Server Error</h1>' })
      : route.continue(),
  );
  await page.goto('/app');
  const retry = page.getByRole('button', { name: 'Try again' });
  await expect(retry).toBeVisible({ timeout: 20_000 });
  await expect(page.locator('[aria-busy=true]')).toHaveCount(0);
  // No raw server text leaks into the page.
  await expect(page.getByText('Internal Server Error')).toHaveCount(0);
  fail = false;
  await retry.tap();
  await expect(retry).toHaveCount(0);
  await expect(page.locator('main').getByText('Marketing research').first()).toBeVisible();
});

test('a failed mutation keeps the form and its input', async ({ context, page }) => {
  await signIn(context, await registerUser());
  await page.route(/\/api\/v1\/projects$/, (route) =>
    route.request().method() === 'POST'
      ? route.fulfill({ status: 500, contentType: 'application/json', body: '{"detail":"boom"}' })
      : route.continue(),
  );
  await page.goto('/app/projects?new=1');
  const dialog = page.getByRole('dialog');
  await dialog.locator('input[name=name]').fill('Keeps my input');
  await dialog.locator('button[type=submit]').tap();
  await expect(dialog.getByRole('alert')).toBeVisible();
  await expect(dialog.getByText('boom')).toHaveCount(0);
  await expect(dialog.locator('input[name=name]')).toHaveValue('Keeps my input');
});

test('a page whose code cannot be downloaded shows the offline screen with a retry', async ({ context, page }) => {
  await signIn(context, await registerUser());
  await page.goto('/app');
  await expect(tabBar(page)).toBeVisible();
  // The lazy chunk of the Teams page is unreachable (network blip on a phone).
  let blocked = true;
  await page.route(/TeamsPage/, (route) => (blocked ? route.abort('internetdisconnected') : route.continue()));
  await tabBar(page).locator('a[href="/app/teams"]').tap();
  await expect(page.getByRole('heading', { name: 'No connection' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('500')).toHaveCount(0);
  blocked = false;
  await page.getByRole('button', { name: 'Try again' }).tap();
  await expect(page.getByRole('heading', { name: 'Teams', level: 1 })).toBeVisible();
});

test('an expired access token is refreshed silently', async ({ context, page }) => {
  await signIn(context, await demoUser());
  await page.goto('/app/projects');
  await expect(page.locator('main').getByText('Marketing research').first()).toBeVisible();
  // Break the stored access token before the app boots again.
  await page.addInitScript(() => {
    const auth = JSON.parse(localStorage.getItem('dt.auth') ?? '{}');
    auth.accessToken = 'broken.access.token';
    localStorage.setItem('dt.auth', JSON.stringify(auth));
  });
  await page.reload();
  await expect(page.locator('main').getByText('Marketing research').first()).toBeVisible();
  await expect(page).toHaveURL(/\/app\/projects$/);
});

test('a dead session sends the user to the login page instead of spinning forever', async ({ context, page }) => {
  await signIn(context, await demoUser());
  await page.goto('/app/projects');
  await expect(tabBar(page)).toBeVisible();
  await page.addInitScript(() => {
    if (!localStorage.getItem('dt.auth')) return;
    localStorage.setItem(
      'dt.auth',
      JSON.stringify({ accessToken: 'broken', refreshToken: 'broken', expiresAt: 0, user: null }),
    );
  });
  await page.goto('/app/tasks');
  await expect(page).toHaveURL(/\/login$/);
  await expect(page.locator('input[name=identifier]')).toBeVisible();
});

test('logging out in one tab logs the other tab out', async ({ context, page }) => {
  await signIn(context, await demoUser());
  await page.goto('/app/projects');
  const second = await context.newPage();
  await second.goto('/app');
  await moreButton(second).tap();
  await second.getByRole('dialog').getByRole('button', { name: 'Log out' }).tap();
  await expect(second).toHaveURL(/\/$/);
  await expect(page).toHaveURL(/\/login$/);
});

test('forgot password: the confirmation keeps a translated tab title', async ({ context, page }) => {
  await setLanguage(context, 'ru');
  await page.goto('/forgot-password');
  await page.locator('input[name=email]').fill('nobody@example.com');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('link', { name: /войти|вход/i }).first()).toBeVisible();
  await expect(page).toHaveTitle(/· DreamTeam$/);
  await expect(page).not.toHaveTitle(/project management/i);
});

test('a server that never answers ends in an error with Retry, not an endless skeleton', async ({
  context,
  page,
}) => {
  test.setTimeout(120_000);
  await signIn(context, await demoUser());
  let hang = true;
  const pending: (() => void)[] = [];
  await page.route(/\/api\/v1\/teams$/, (route) => {
    if (!hang) return route.continue();
    // Never answer while "hanging"; the request is released at the end of the test.
    pending.push(() => void route.abort().catch(() => undefined));
  });
  await page.goto('/app/teams');
  const retry = page.getByRole('button', { name: 'Try again' });
  // 15 s per attempt, three attempts.
  await expect(retry).toBeVisible({ timeout: 70_000 });
  await expect(page.locator('main [aria-busy=true]')).toHaveCount(0);
  hang = false;
  pending.forEach((release) => release());
  await retry.tap();
  await expect(page.getByText('Research Squad').first()).toBeVisible();
});
