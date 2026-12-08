import { expect, test, type Page } from '@playwright/test';
import {
  api,
  createProject,
  demoUser,
  expectLoaded,
  expectNoHorizontalOverflow,
  listProjects,
  registerUser,
  setLanguage,
  signIn,
  type Auth,
} from '../helpers';

const LONG_WORD =
  'Supercalifragilisticexpialidocious_ОченьДлинноеНазваниеБезЕдиногоПробелаКотороеНеДолжноЛоматьВёрстку';

async function visit(page: Page, path: string) {
  await page.goto(path);
  await expect(page.locator('h1').first()).toBeVisible();
  await expectLoaded(page);
  await expectNoHorizontalOverflow(page);
}

// The smallest phone we support; Russian and Kazakh strings are the longest.
test.describe('no sideways scrolling on a 360px phone', () => {
  test.use({ viewport: { width: 360, height: 740 } });

  for (const lang of ['ru', 'kk'] as const) {
    test(`public pages (${lang})`, async ({ context, page }) => {
      await setLanguage(context, lang);
      for (const path of ['/', '/login', '/register', '/forgot-password', '/reset-password?token=x', '/nope']) {
        await visit(page, path);
      }
    });

    test(`app pages with the demo data (${lang})`, async ({ context, page }) => {
      test.slow();
      const auth = await demoUser(lang);
      const projects = await listProjects(auth);
      const project = projects.find((p) => p.progress.total > 0) ?? projects[0];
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
        `${base}/ai?view=planner`,
        `${base}/ai?view=report`,
        '/app/tasks',
        '/app/teams',
        `/app/teams/${teams[0].id}`,
        '/app/invitations',
        '/app/search?q=a',
        '/app/settings/profile',
        '/app/settings/security',
        '/app/settings/preferences',
        '/app/portfolio',
        '/app/admin',
      ]) {
        await visit(page, path);
      }
    });
  }

  test('extremely long names without spaces', async ({ context, page }) => {
    const auth = await registerUser({ full_name: `${LONG_WORD.slice(0, 70)} <b>x</b>` });
    const project = await createProject(auth, LONG_WORD.slice(0, 110));
    const token = auth.access_token;
    await api(`/projects/${project.id}/tasks/bulk`, {
      token,
      body: {
        tasks: [
          { title: `${LONG_WORD}${LONG_WORD}`.slice(0, 190), description: LONG_WORD.repeat(4), assignee_id: auth.user.id },
          { title: '<b>html</b> "\'<script>alert(1)</script> 😀', deadline: new Date().toISOString().slice(0, 10) },
        ],
      },
    });
    await api(`/projects/${project.id}/messages`, { token, body: { body: `${LONG_WORD}${LONG_WORD}` } });
    const team = await api<{ id: string }>('/teams', {
      token,
      body: { name: LONG_WORD.slice(0, 80), description: LONG_WORD.repeat(3) },
    });
    await signIn(context, auth);
    const base = `/app/projects/${project.id}`;
    for (const path of [
      '/app',
      '/app/projects',
      `${base}/overview`,
      `${base}/board`,
      `${base}/board?view=list`,
      `${base}/chat`,
      `${base}/members`,
      '/app/tasks',
      '/app/teams',
      `/app/teams/${team.id}`,
      `/app/search?q=${encodeURIComponent('Supercali')}`,
      '/app/settings/profile',
    ]) {
      await visit(page, path);
    }
    // HTML-looking input is shown as text, never rendered.
    await page.goto(`${base}/board`);
    await expect(page.getByText('<b>html</b>', { exact: false }).first()).toBeVisible();
    await expect(page.locator('main b', { hasText: /^html$/ })).toHaveCount(0);
    // The task drawer with a 190-character title.
    await page.locator('[data-task-id]').first().tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });

  test('AI plan review fits the screen', async ({ context, page }) => {
    const auth = await demoUser('ru');
    const project = (await listProjects(auth)).find((p) => p.progress.total > 0)!;
    await signIn(context, auth, 'ru');
    // The AI call is mocked: no real request is spent.
    await page.route('**/ai/plan', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          summary: 'План из трёх задач.',
          tasks: [1, 2, 3].map((i) => ({
            title: `Задача плана ${i}: подготовить раздел отчёта`,
            description: 'Описание задачи',
            priority: 'medium',
            deadline: new Date().toISOString().slice(0, 10),
            assignee_id: null,
            estimate_hours: 4,
          })),
        }),
      }),
    );
    await page.goto(`/app/projects/${project.id}/ai?view=planner`);
    await page
      .locator('main textarea')
      .first()
      .fill('Нужно провести исследование спроса на кофейню в кампусе: опрос, интервью, отчёт и презентация.');
    await page.locator('main button[type=submit]').first().tap();
    await expect(page.locator('main input[value^="Задача плана 1"]')).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('tablet', () => {
  test.use({ viewport: { width: 820, height: 1180 } });

  test('tables scroll inside their card, the page does not scroll sideways', async ({ context, page }) => {
    const auth = await demoUser('ru');
    const project = (await listProjects(auth)).find((p) => p.progress.total > 0)!;
    await signIn(context, auth, 'ru');
    await visit(page, `/app/projects/${project.id}/members`);
    await visit(page, `/app/projects/${project.id}/board?view=list`);
    await visit(page, '/app/portfolio');
  });
});

test('board: three-digit column counters stay on one line', async ({ context, page }) => {
  const auth: Auth = await registerUser();
  const project = await createProject(auth, 'Big board');
  for (let batch = 0; batch < 2; batch++) {
    await api(`/projects/${project.id}/tasks/bulk`, {
      token: auth.access_token,
      body: { tasks: Array.from({ length: 50 }, (_, i) => ({ title: `Task ${batch * 50 + i + 1}` })) },
    });
  }
  await signIn(context, auth);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(`/app/projects/${project.id}/board`);
  const counter = page.getByRole('group').getByText('100', { exact: true });
  await expect(counter).toBeVisible();
  const box = await counter.boundingBox();
  expect(box!.height).toBeLessThan(22);
  await expectNoHorizontalOverflow(page);
  // All hundred cards are rendered in the first column.
  await expect(page.locator('[data-task-id]')).toHaveCount(100);
});

test('avatar initials ignore punctuation and emoji in names', async ({ context, page }) => {
  const auth = await registerUser({ full_name: '<b>x</b> "\'<script>alert(1)</script> 😀' });
  await signIn(context, auth);
  await page.goto('/app/settings/profile');
  await expect(page.locator('h1').first()).toBeVisible();
  const initials = await page.locator('main span[aria-hidden]', { hasText: /^[A-ZА-Я0-9?]{1,2}$/ }).first().textContent();
  // First letters of the first and the last word that have one: <b>x</b> ... <script>.
  expect(initials).toBe('BS');
});
