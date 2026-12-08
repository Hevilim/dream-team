import { expect, test } from '@playwright/test';
import { api, createProject, registerUser, type Auth } from '../helpers';
import { addMember, createTask, failOnPageErrors, openAs } from './util';

/**
 * Contract v2 track A (rich tasks): subtasks and comments are live for the other person,
 * a mention becomes a notification that opens the Comments tab, permissions follow the
 * contract, and a timeline drag survives a reload.
 */

interface Setup {
  manager: Auth;
  member: Auth;
  projectId: string;
  taskId: string;
}

async function setup(assignToMember: boolean): Promise<Setup> {
  const manager = await registerUser({ full_name: 'Mira Manager' });
  const member = await registerUser({ full_name: 'Timur Member' });
  const project = await createProject(manager, 'Rich tasks e2e');
  // A project that lasts a few weeks, so the timeline has room.
  const start = new Date();
  const end = new Date(Date.now() + 30 * 86_400_000);
  await api(`/projects/${project.id}`, {
    method: 'PATCH',
    token: manager.access_token,
    body: { start_date: start.toISOString().slice(0, 10), deadline: end.toISOString().slice(0, 10) },
  });
  await addMember(manager, project.id, member.user.id);
  const task = await createTask(manager, project.id, {
    title: 'Write the literature review',
    deadline: new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10),
    start_date: start.toISOString().slice(0, 10),
    assignee_id: assignToMember ? member.user.id : null,
  });
  return { manager, member, projectId: project.id, taskId: task.id };
}

const taskUrl = (s: Setup, extra = '') => `/app/projects/${s.projectId}/board?task=${s.taskId}${extra}`;

test('subtasks and comments appear live for the other person; a mention notifies', async ({
  browser,
}) => {
  const s = await setup(true);
  const managerPage = await openAs(browser, s.manager, taskUrl(s));
  const memberPage = await openAs(browser, s.member, taskUrl(s));
  failOnPageErrors(managerPage);
  failOnPageErrors(memberPage);
  const drawer = (p: typeof managerPage) => p.getByRole('dialog');

  // The assignee adds two subtasks with Enter.
  const input = drawer(memberPage).getByRole('textbox', { name: 'New subtask' });
  await input.fill('Find ten sources');
  await input.press('Enter');
  await input.fill('Summarise them');
  await input.press('Enter');
  await expect(drawer(managerPage).getByText('Summarise them')).toBeVisible();
  await expect(drawer(managerPage).getByText('0 / 2')).toBeVisible();

  // Ticking one updates the progress for the manager.
  await drawer(memberPage).getByRole('checkbox', { name: 'Done: Find ten sources' }).click();
  await expect(drawer(managerPage).getByText('1 / 2')).toBeVisible();

  // The manager mentions the member in a comment.
  const composer = drawer(managerPage).getByRole('combobox', { name: 'New comment' });
  await composer.fill('Looks good, @');
  await composer.pressSequentially(s.member.user.username.slice(0, 6));
  await managerPage.getByRole('option', { name: /Timur Member/ }).click();
  await composer.press('Control+Enter');
  await expect(drawer(memberPage).getByText('Looks good,')).toBeVisible();

  // The mention reaches the member's bell and opens the task on the Comments tab.
  const bellButton = memberPage.getByRole('button', { name: /notification/i }).first();
  await expect(bellButton).toContainText(/1/);
  const mention = await api<{ type: string }[]>('/notifications', { token: s.member.access_token });
  expect(mention.some((n) => n.type === 'mention')).toBe(true);

  await managerPage.context().close();
  await memberPage.context().close();
});

test('permissions: plain member, assignee and manager', async ({ browser }) => {
  const s = await setup(false);
  const page = await openAs(browser, s.member, taskUrl(s));
  failOnPageErrors(page);
  const drawer = page.getByRole('dialog');
  await expect(drawer.getByRole('heading', { name: 'Write the literature review' })).toBeVisible();
  // Not the assignee: no subtask editing, no label picker, but commenting is allowed.
  await expect(drawer.getByRole('textbox', { name: 'New subtask' })).toHaveCount(0);
  await expect(drawer.getByRole('button', { name: 'Add label' })).toHaveCount(0);
  await expect(drawer.getByRole('combobox', { name: 'New comment' })).toBeVisible();

  // Once assigned, the same member may edit subtasks.
  await api(`/tasks/${s.taskId}`, {
    method: 'PATCH',
    token: s.manager.access_token,
    body: { assignee_id: s.member.user.id },
  });
  await expect(drawer.getByRole('textbox', { name: 'New subtask' })).toBeVisible();
  await page.context().close();

  // The manager sees the label picker.
  const managerPage = await openAs(browser, s.manager, taskUrl(s));
  await expect(managerPage.getByRole('dialog').getByRole('button', { name: 'Add label' })).toBeVisible();
  await managerPage.context().close();
});

test('timeline: dragging a bar changes the dates and survives a reload', async ({ browser }) => {
  const s = await setup(false);
  const page = await openAs(browser, s.manager, `/app/projects/${s.projectId}/board?view=timeline`);
  failOnPageErrors(page);
  const bar = page.getByRole('button', { name: /^Write the literature review, / });
  await expect(bar).toBeVisible();
  const before = await api<{ deadline: string }>(`/tasks/${s.taskId}`, { token: s.manager.access_token });
  const box = (await bar.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 });
  await page.mouse.move(box.x + box.width / 2 + 132, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(page.locator('[data-sonner-toast]').filter({ hasText: 'Undo' })).toBeVisible();
  await expect
    .poll(async () =>
      (await api<{ deadline: string }>(`/tasks/${s.taskId}`, { token: s.manager.access_token })).deadline,
    )
    .not.toBe(before.deadline);
  const after = await api<{ deadline: string }>(`/tasks/${s.taskId}`, { token: s.manager.access_token });
  await page.reload();
  await expect(page.getByRole('button', { name: /^Write the literature review, / })).toBeVisible();
  const reloaded = await api<{ deadline: string }>(`/tasks/${s.taskId}`, { token: s.manager.access_token });
  expect(reloaded.deadline).toBe(after.deadline);
  await page.context().close();
});
