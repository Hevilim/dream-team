import { expect, test } from '@playwright/test';
import { createProject, expectNoHorizontalOverflow, registerUser, signIn } from '../helpers';

// 1x1 transparent PNG.
const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

test('files: upload, preview, and Back closes the full-screen preview', async ({ context, page }) => {
  const auth = await registerUser();
  const project = await createProject(auth, 'Files project');
  await signIn(context, auth);
  await page.goto(`/app/projects/${project.id}/files`);
  await page.locator('input[type=file]').first().setInputFiles([
    { name: 'photo.png', mimeType: 'image/png', buffer: PNG },
    { name: 'empty.txt', mimeType: 'text/plain', buffer: Buffer.alloc(0) },
    { name: 'virus.exe', mimeType: 'application/octet-stream', buffer: Buffer.from('MZ') },
  ]);

  // Problems are explained per file, the good file is uploaded.
  await expect(page.getByText('The file is empty.')).toBeVisible();
  await expect(page.getByText(".exe files can't be uploaded.")).toBeVisible();
  const row = page.getByRole('button', { name: /^photo\.png/ }).first();
  await expect(row).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await row.tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.goBack();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page).toHaveURL(new RegExp(`/app/projects/${project.id}/files$`));

  // Closing with the button does not leave a dead history entry either.
  await row.tap();
  await page.getByRole('dialog').getByRole('button', { name: 'Close' }).tap();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/files$/);
});
