import { expect, test } from '@playwright/test';
import { api, createProject, registerUser, type Auth } from '../helpers';
import { addMember, bell, createTask, openAs, toast } from './util';

/** Two people in the same project: what one does, the other sees without reloading. */
let manager: Auth;
let member: Auth;

test.beforeAll(async () => {
  manager = await registerUser({ full_name: 'Mona Manager' });
  member = await registerUser({ full_name: 'Milan Member' });
});

test('assignment notifies the member live; reading syncs between tabs @cross', async ({
  browser,
}) => {
  const project = await createProject(manager, 'Realtime notify');
  await addMember(manager, project.id, member.user.id);

  const tab1 = await openAs(browser, member, '/app/tasks');
  const tab2 = await tab1.context().newPage();
  await tab2.goto('/app');
  // "You were added to the project" is already there.
  await expect(bell(tab1)).toHaveAccessibleName(/1 unread/);
  await expect(bell(tab2)).toHaveAccessibleName(/1 unread/);

  await createTask(manager, project.id, { title: 'Live assigned task', assignee_id: member.user.id });
  await expect(toast(tab1, /New task for you: Live assigned task/)).toBeVisible();
  await expect(tab1.getByRole('main').getByText('Live assigned task')).toBeVisible();
  await expect(bell(tab1)).toHaveAccessibleName(/2 unread/);
  await expect(bell(tab2)).toHaveAccessibleName(/2 unread/);
  // One socket event = one toast, also after moving between pages.
  await expect(tab1.locator('[data-sonner-toast]').filter({ hasText: 'Live assigned task' })).toHaveCount(1);

  await bell(tab1).click();
  await tab1.getByRole('button', { name: /mark all/i }).click();
  await expect(bell(tab2)).not.toHaveAccessibleName(/unread/);
  await tab1.context().close();
});

test('a status change by the assignee moves the card on the manager board @cross', async ({
  browser,
}) => {
  const project = await createProject(manager, 'Realtime board');
  await addMember(manager, project.id, member.user.id);
  const task = await createTask(manager, project.id, {
    title: 'Shared task',
    assignee_id: member.user.id,
  });

  const boss = await openAs(browser, manager, `/app/projects/${project.id}/board`);
  const worker = await openAs(browser, member, `/app/projects/${project.id}/board?task=${task.id}`);
  const column = (name: string) => boss.getByRole('region', { name: new RegExp(`^${name}`) });
  await expect(column('Not done').getByText('Shared task')).toBeVisible();

  await worker.getByRole('dialog').getByRole('combobox').first().click();
  await worker.getByRole('option', { name: 'Done', exact: true }).click();
  await expect(column('Done').getByText('Shared task')).toBeVisible();

  // The dashboard follows (AC-09 / AC-14).
  await boss.getByRole('link', { name: 'Overview' }).click();
  await expect(boss.getByText(/1 of 1 tasks? (is|are) done/)).toBeVisible();

  // Deleting the task closes the drawer of whoever has it open.
  await api(`/tasks/${task.id}`, { method: 'DELETE', token: manager.access_token });
  await expect(toast(worker, /deleted/)).toBeVisible();
  await expect(worker.getByRole('dialog')).toHaveCount(0);
  await boss.context().close();
  await worker.context().close();
});

test('losing access and project deletion are handled while the project is open', async ({
  browser,
}) => {
  const project = await createProject(manager, 'Realtime access');
  await addMember(manager, project.id, member.user.id);
  const page = await openAs(browser, member, `/app/projects/${project.id}/board`);
  await expect(page.getByRole('heading', { name: 'Realtime access' })).toBeVisible();

  await api(`/projects/${project.id}/members/${member.user.id}`, {
    method: 'DELETE',
    token: manager.access_token,
  });
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await expect(page.getByRole('complementary').getByText('Realtime access')).toHaveCount(0);

  await addMember(manager, project.id, member.user.id);
  await page.goto(`/app/projects/${project.id}/overview`);
  await expect(page.getByRole('heading', { name: 'Realtime access' })).toBeVisible();
  await api(`/projects/${project.id}`, { method: 'DELETE', token: manager.access_token });
  await expect(toast(page, /project was deleted/i)).toBeVisible();
  await expect(page).toHaveURL(/\/app\/projects$/);
  await page.context().close();
});
