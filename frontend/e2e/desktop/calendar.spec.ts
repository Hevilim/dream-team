import { expect, test } from '@playwright/test';
import { createProject, registerUser } from '../helpers';
import { createTask, failOnPageErrors, openAs } from './util';

test('calendar shows my deadline and opens the task', async ({ browser }) => {
  const me = await registerUser({ full_name: 'Calendar Person' });
  const project = await createProject(me, 'Calendar e2e');
  const today = new Date();
  const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  await createTask(me, project.id, { title: 'Hand in the draft', deadline: iso, assignee_id: me.user.id });

  const page = await openAs(browser, me, '/app/calendar');
  failOnPageErrors(page);
  await expect(page.getByRole('grid')).toBeVisible();
  // The selected day (today) lists the task in the side panel.
  const item = page.getByRole('complementary').getByRole('link', { name: /Hand in the draft/ });
  await expect(item).toBeVisible();

  // Keyboard: arrow keys move the selected day.
  await page.locator('[data-day][tabindex="0"]').focus();
  await page.keyboard.press('ArrowRight');
  await expect(page).toHaveURL(/day=/);
  await page.getByRole('button', { name: 'Today' }).click();
  await expect(page).not.toHaveURL(/day=/);

  await item.click();
  await expect(page).toHaveURL(new RegExp(`/app/projects/${project.id}/board\\?task=`));
  await expect(page.getByRole('dialog').getByText('Hand in the draft')).toBeVisible();
  await page.context().close();
});
