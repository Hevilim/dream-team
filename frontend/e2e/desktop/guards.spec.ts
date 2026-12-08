import { expect, test } from '@playwright/test';
import { createProject, registerUser, signIn, type Auth } from '../helpers';
import { failOnPageErrors } from './util';

/** AC-39: typing protected or broken URLs by hand never shows data or a broken screen. */
let owner: Auth;
let stranger: Auth;
let projectId = '';

test.beforeAll(async () => {
  owner = await registerUser();
  stranger = await registerUser();
  projectId = (await createProject(owner, 'Private project')).id;
});

test('a guest is sent to the login page', async ({ page }) => {
  for (const url of ['/app', '/app/admin/users', `/app/projects/${projectId}/board`]) {
    await page.goto(url);
    await expect(page).toHaveURL(/\/login$/);
  }
});

test('a member cannot open admin, portfolio or a foreign project', async ({ page, context }) => {
  failOnPageErrors(page);
  await signIn(context, stranger, 'en');
  for (const url of ['/app/admin', '/app/admin/logs', '/app/portfolio']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: /don't have access/ })).toBeVisible();
  }
  for (const tab of ['overview', 'board', 'files', 'chat', 'members', 'ai']) {
    await page.goto(`/app/projects/${projectId}/${tab}`);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
    await expect(page.getByText('Private project')).toHaveCount(0);
  }
  await expect(page.getByRole('link', { name: 'Admin' })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Portfolio' })).toHaveCount(0);
});

test('malformed ids and query strings end in "not found", not in an error', async ({
  page,
  context,
}) => {
  failOnPageErrors(page);
  await signIn(context, owner, 'en');
  for (const url of ['/app/projects/zzz/board', '/app/teams/not-a-uuid', '/app/nowhere']) {
    await page.goto(url);
    await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  }
  // Regression: `?task=abc` used to show "Some fields need attention. Check the form…".
  await page.goto(`/app/projects/${projectId}/board?task=abc&x=%00%FF<script>`);
  await expect(page.getByRole('dialog').getByText('Task not found')).toBeVisible();
  await page.getByRole('button', { name: 'Back to the board' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);

  await page.goto('/app/tasks?status=zzz&priority=1&project_id=abc&group=nope');
  await expect(page.getByRole('heading', { name: 'My tasks' })).toBeVisible();
  await expect(page.getByText(/Couldn't load/)).toHaveCount(0);
});

test('a very long search query still searches', async ({ page, context }) => {
  // Regression: the API caps `q` at 100 characters and answered 422 → "Check the form".
  await signIn(context, owner, 'en');
  await page.goto(`/app/search?q=${'Private project '.repeat(20)}`);
  await expect(page.getByRole('heading', { name: 'Search' })).toBeVisible();
  await expect(page.getByText(/Nothing|No results|ничего/i).first()).toBeVisible();
  await expect(page.getByText(/Couldn't load|need attention/)).toHaveCount(0);
});
