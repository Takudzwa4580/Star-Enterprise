import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
async function login(page: Page, uid: string) {
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(uid + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill('Demo-only-937!');
  await button(page, 'Sign in').click();
}
const go = (page: Page, name: string) =>
  page.getByRole('navigation').getByRole('button', { name, exact: true }).click();
const status = (page: Page) => page.getByRole('status');

test.beforeEach(async ({ page }) => {
  await page.route('**/*', (route) =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
});

test('a shop day: settings, sale, expense approval, creditor and report', async ({ page, browser }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await login(page, 'owner');
  await expect(page.locator('h1')).toHaveText('Business overview', { timeout: 15000 });

  await go(page, 'Settings');
  await page.getByLabel('Business name').fill('Star Test Shop');
  await button(page, 'Save details').click();
  await expect(status(page)).toContainText('Business details saved');
  await page.getByLabel('ZiG for 1 USD').fill('25');
  await button(page, 'Update rate').click();
  await expect(page.getByText('1 USD = 25 ZiG')).toBeVisible({ timeout: 15000 });

  const cashier = await (await browser.newContext()).newPage();
  cashier.on('pageerror', (e) => errors.push(e.message));
  await login(cashier, 'worker1');
  await expect(cashier.locator('h1')).toHaveText('Point of Sale', { timeout: 15000 });
  await expect(cashier.getByRole('button', { name: /^Rice/ })).toBeVisible({ timeout: 15000 });
  const search = cashier.getByPlaceholder('Scan barcode or search products');
  await search.fill('001');
  await search.press('Enter');
  await cashier.getByLabel('Quantity of Rice').fill('2');
  await expect(cashier.getByTestId('sale-total')).toHaveText('USD 7.00');
  // The cart survives a look at another screen.
  await go(cashier, 'Products');
  await go(cashier, 'Point of Sale');
  await cashier.getByLabel('Cash received').fill('5');
  await expect(button(cashier, 'Complete sale')).toBeDisabled();
  await cashier.getByLabel('Cash received').fill('10');
  await button(cashier, 'Complete sale').click();
  const receipt = cashier.locator('#receipt');
  await expect(receipt).toContainText('Star Test Shop', { timeout: 15000 });
  await expect(receipt).toContainText('Change USD 3.00');
  await button(cashier, 'Close').click();

  // The same till takes ZiG at the owner's rate.
  await cashier.getByRole('button', { name: /^Rice/ }).click();
  await cashier.getByLabel('Payment currency').selectOption('ZiG');
  await cashier.getByLabel('Payment method').selectOption('online');
  await expect(cashier.getByTestId('sale-total')).toHaveText('ZiG 87.50', { timeout: 15000 });
  await cashier.getByRole('checkbox').check();
  await button(cashier, 'Complete sale').click();
  await expect(receipt).toContainText('ZiG 87.50', { timeout: 15000 });
  await button(cashier, 'Close').click();
  await cashier.getByRole('button', { name: /^Rice/ }).click();
  await cashier.getByLabel('Quantity of Rice').fill('9');
  await expect(cashier.getByText('Only 2 left')).toBeVisible();

  await button(cashier, 'Record expense').click();
  const form = cashier.getByRole('dialog');
  await form.getByLabel('Description').fill('Cleaning');
  await form.getByLabel('Amount').fill('4.25');
  await button(cashier, 'Submit for approval').click();
  await expect(status(cashier)).toContainText('submitted for approval');

  await go(page, 'Approvals');
  await page.getByRole('button', { name: /Expense · Cleaning/ }).click();
  await button(page, 'Approve').click();
  await expect(status(page)).toContainText('Request approved');

  await go(page, 'Creditors');
  await button(page, 'Add creditor').click();
  const creditor = page.getByRole('dialog');
  await creditor.getByLabel('Creditor name').fill('Mbare Wholesalers');
  await creditor.getByLabel('Amount owed').fill('30');
  await creditor.getByLabel('Reason').fill('Opening debt');
  await button(page, 'Save creditor').click();
  await page.getByRole('button', { name: /Mbare Wholesalers/ }).click();
  await creditor.getByLabel('Repayment amount').fill('30.01');
  await button(page, 'Record repayment').click();
  await expect(creditor.getByRole('alert')).toContainText('exceeds');
  await creditor.getByLabel('Repayment amount').fill('10');
  await button(page, 'Record repayment').click();
  await expect(page.getByRole('button', { name: /Mbare Wholesalers/ })).toContainText('USD 20.00');

  await go(page, 'Accounts');
  // Two sales of 7.00 and 3.50, cost 6.00, expense 4.25.
  const stat = (label: string) => page.locator('section', { hasText: label }).last();
  await expect(stat('Net operating profit')).toContainText('USD 0.25', { timeout: 20000 });
  await expect(stat('Gross profit less expenses')).toContainText('USD 0.25');
  await expect(page.getByText('USD 992.75')).toBeVisible(); // 1000 + 7 - 4.25 - 10
  await expect(page.getByText('USD 1,003.50')).toBeVisible();
  const download = page.waitForEvent('download');
  await button(page, 'Export CSV').click();
  expect((await download).suggestedFilename()).toContain('star-enterprise');
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await page.screenshot({ path: `artifacts/S05/accounts-${width}.png`, fullPage: true });
    await cashier.setViewportSize({ width, height: 900 });
    expect(await cashier.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await cashier.screenshot({ path: `artifacts/S05/pos-${width}.png`, fullPage: true });
  }
  expect(errors).toEqual([]);
});

test('owner refunds a sale, corrects a count, counts the till and downloads the records', async ({ page }) => {
  await login(page, 'owner');
  await expect(page.locator('h1')).toHaveText('Business overview', { timeout: 15000 });
  await go(page, 'Point of Sale');
  await page.getByRole('button', { name: /^Rice/ }).click();
  await page.getByLabel('Cash received').fill('3.50');
  await button(page, 'Complete sale').click();
  const receipt = page.getByRole('dialog');
  await expect(receipt).toContainText('Change USD 0.00', { timeout: 15000 });
  await button(page, 'Refund').click(); // Enabled once the sale is in the accounts.
  await receipt.getByLabel('Reason').fill('Torn bag');
  await receipt.getByLabel('Refund quantity of Rice').fill('2');
  await button(page, 'Confirm refund').click();
  await expect(receipt.getByRole('alert')).toContainText('more than was sold');
  await receipt.getByLabel('Refund quantity of Rice').fill('1');
  await receipt.getByLabel('Rice back on the shelf').uncheck();
  await page.screenshot({ path: 'artifacts/S06/refund.png' });
  await button(page, 'Confirm refund').click();
  await expect(receipt).toContainText('Refunded USD 3.50 · Torn bag', { timeout: 15000 });
  await expect(button(page, 'Refund')).toHaveCount(0);
  await button(page, 'Close').click();

  await go(page, 'Products & Inventory');
  await button(page, 'Rice').click();
  await button(page, 'Count Stock').click();
  await page.getByLabel('Counted quantity').fill('0.5');
  await page.getByLabel('Reason').fill('Missing');
  await button(page, 'Save count').click();
  await expect(status(page)).toContainText('Stock count saved');
  await expect(page.getByRole('row').filter({ hasText: 'R1' })).toContainText('0.5 each');

  await go(page, 'Accounts');
  await expect(page.locator('section', { hasText: 'Stock count losses' }).last()).toContainText('USD', { timeout: 15000 });
  await button(page, 'Count till').click();
  const till = page.getByRole('dialog');
  const shown = (await till.locator('strong').innerText()).replace(/[^\d.]/g, '');
  await button(page, 'Save till count').click();
  await expect(till.getByRole('alert')).toContainText('USD cash counted must be a number');
  await till.getByLabel('USD cash counted').fill((Number(shown) - 2).toFixed(2));
  await till.getByLabel('Notes').fill('Evening');
  await page.setViewportSize({ width: 390, height: 900 });
  await page.screenshot({ path: 'artifacts/S07/till-390.png' });
  await button(page, 'Save till count').click();
  await expect(status(page)).toContainText('Till count saved. Short USD 2.00.', { timeout: 15000 });
  await expect(page.locator('section', { hasText: 'Till differences' }).last()).toContainText('−USD 2.00', { timeout: 15000 });
  await page.getByRole('tab', { name: 'Till counts' }).click();
  await expect(page.getByText('Short USD 2.00', { exact: true })).toBeVisible();
  await page.screenshot({ path: 'artifacts/S07/counts-390.png', fullPage: true });
  await page.getByRole('tab', { name: 'Reports' }).click();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.screenshot({ path: 'artifacts/S06/accounts-390.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await go(page, 'Settings');
  const download = page.waitForEvent('download');
  await button(page, 'Download records').click();
  const records = JSON.parse(readFileSync(await (await download).path(), 'utf8'));
  expect(records.refunds).toHaveLength(1);
  expect(records.stockAdjustments[0].reason).toBe('Missing');
  expect(records.tillCounts[0].differenceMinor).toBe(-200);
  expect(records.sales[0].createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
  await expect(status(page)).toContainText('Saved');
  await page.getByRole('navigation').getByRole('button').first().click();
  await expect(page.getByRole('button', { name: /Till count today/ })).toContainText('Short USD 2.00', { timeout: 15000 });
});
