import { expect, test } from '@playwright/test';

test('scan fixture site, browse results, export CSV', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Website URL').fill('http://127.0.0.1:4010');
  await page.getByLabel('Scan service URL').fill('http://127.0.0.1:4011');
  await page.getByLabel('Check external links (throttled)').uncheck();
  await page.getByRole('button', { name: 'Scan', exact: true }).click();

  await expect(page.getByText('Pages discovered')).toBeVisible({ timeout: 60_000 });
  await expect(page.locator('.card strong').nth(2)).not.toHaveText('–', { timeout: 60_000 });

  await page.getByRole('tab', { name: 'Broken Links' }).click();
  await page.getByLabel('Search').fill('/missing');
  const rows = page.locator('tr.row');
  await expect(rows.first()).toContainText('critical');
  await rows.first().click();
  await expect(page.getByText('Suggested action')).toBeVisible();

  const [download] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: /Export CSV/ }).click()]);
  expect(download.suggestedFilename()).toBe('integrity-broken-links.csv');

  await page.getByRole('tab', { name: 'Missing Assets' }).click();
  await expect(page.locator('tr.row')).toHaveCount(5);
});

test('unsupported source blocks scanning with a clear message', async ({ page }) => {
  await page.goto('/');
  await page.getByLabel('Authoring source').selectOption('sharepoint');
  await expect(page.getByText(/planned for a later release/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Scan', exact: true })).toBeDisabled();
});
