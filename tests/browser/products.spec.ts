import { test, expect, type Page } from '@playwright/test';
import { randomUUID } from 'node:crypto';

const click = (page: Page, name: string) => page.getByRole('button', { name, exact: true }).click();
const fill = (page: Page, label: string, value: string) =>
  page.getByRole('dialog').getByLabel(label, { exact: true }).fill(value);
const search = (page: Page) => page.getByPlaceholder('Search name, SKU or barcode');
async function login(page: Page, uid: string) {
  await page.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  );
  await page.goto('/');
  await page.getByLabel('Email', { exact: true }).fill(uid + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill('Demo-only-937!');
  await click(page, 'Sign in');
  if (page.viewportSize()!.width < 1024) await click(page, 'Open menu');
  await click(page, uid === 'owner' ? 'Products & Inventory' : 'Products');
  await expect(search(page)).toBeVisible();
}
async function fits(page: Page) {
  expect(
    await page.evaluate(() =>
      [document.documentElement, ...Array.from(document.querySelectorAll('dialog'))].every(
        (e) => e.scrollWidth <= e.clientWidth + 1,
      ),
    ),
  ).toBe(true);
}

test('live owner inventory and isolated mobile worker proposals', async ({ page, browser }) => {
  page.setDefaultTimeout(8000);
  const sku = randomUUID(),
    name = 'Tea ' + sku.slice(0, 8),
    edited = name + ' green';
  await login(page, 'owner');
  await click(page, 'Add Product');
  await click(page, 'Save');
  await expect(page.locator('dialog').getByRole('alert')).toContainText('name');
  await fill(page, 'Name', name);
  await fill(page, 'Category', 'Tea');
  await fill(page, 'SKU', sku);
  await fill(page, 'Barcode', 'B' + sku);
  await fill(page, 'Selling price', '5.49');
  await fill(page, 'Buying price', '2.11');
  await fill(page, 'Quantity', '2');
  await click(page, 'Save');
  await search(page).fill('B' + sku);
  await click(page, name);
  await click(page, 'Edit Product');
  await fill(page, 'Name', edited);
  await click(page, 'Save');
  await click(page, edited);
  await click(page, 'Add Stock');
  await expect(page.getByRole('dialog')).toContainText(sku);
  const accounts = page.getByRole('dialog').getByLabel('Payment account');
  await expect(accounts.locator('option')).toHaveText(['USD Cash', 'USD Online']);
  await accounts.selectOption('USD_ONLINE');
  await fill(page, 'Buying price', '3.31');
  await fill(page, 'Quantity', '0');
  await click(page, 'Save');
  await expect(page.locator('dialog').getByRole('alert')).toContainText('greater');
  await fill(page, 'Quantity', '1');
  await click(page, 'Save');
  await expect(page.locator('tbody')).toContainText('3 each');
  await click(page, edited);
  for (const value of ['Buying price · USD 3.31', 'Paid · USD Online', '2 → 3', 'USD 2.510000', 'USD 7.53'])
    await expect(page.getByRole('dialog')).toContainText(value);
  await fits(page);
  await page.setViewportSize({ width: 375, height: 812 });
  await fits(page);
  await click(page, 'Close');
  await fits(page);

  const worker = await browser.newPage({
    viewport: { width: 390, height: 844 },
    baseURL: 'http://127.0.0.1:3311',
  });
  const traffic: string[] = [];
  worker.on('request', (r) => {
    if (r.url().includes(':8080')) traffic.push(r.url() + (r.postData() || ''));
  });
  await login(worker, 'worker1');
  await search(worker).fill(sku);
  await worker.getByLabel('Category filter').selectOption('Tea');
  await worker.getByLabel('Stock status').selectOption('In stock');
  await expect(worker.locator('tbody')).toContainText('USD 5.49');
  await click(worker, edited);
  await expect(worker.locator('body')).not.toContainText(/Buying price|valuation|average cost|3\.31|7\.53/i);
  await fits(worker);
  await click(worker, 'Add Stock');
  await fill(worker, 'Buying price', '1.25');
  await fill(worker, 'Quantity', '10');
  await fits(worker);
  await click(worker, 'Submit request');
  await expect(worker.getByText('Add stock · ' + edited, { exact: false })).toContainText('PENDING');
  await click(worker, 'Add Product');
  await fill(worker, 'Name', 'Proposed ' + name);
  await fill(worker, 'Category', 'Tea');
  await fill(worker, 'Buying price', '1');
  await fill(worker, 'Selling price', '2');
  await fits(worker);
  await click(worker, 'Submit request');
  await expect(worker.getByText('New product · Proposed ' + name, { exact: false })).toContainText('PENDING');
  await expect(worker.locator('tbody')).toContainText('3 each');
  await expect(page.locator('tbody')).toContainText('3 each');
  await search(page).fill('Proposed ' + name);
  await expect(page.getByText('No matching products.')).toBeVisible();
  await fits(worker);
  expect(traffic.join('')).toContain('products');
  // Workers send approvalDetails with their own request. rules.test.mjs proves they cannot read it back.
  expect(traffic.join('')).not.toMatch(
    /productFinancials|stockPurchases|stockMovements|financialAccounts|financialTransactions/,
  );
  await worker.close();
  await search(page).fill(edited);
  await click(page, edited);
  await click(page, 'Archive Product');
  await click(page, 'Confirm archive');
  await expect(page.getByText('No matching products.')).toBeVisible();
});

test('catalogue pagination and stock filters reset to the first page', async ({ page }) => {
  await login(page, 'owner');
  const category = randomUUID().slice(0, 8);
  for (let i = 0; i < 11; i++) {
    await click(page, 'Add Product');
    await fill(page, 'Name', category + ' ' + String(i).padStart(2, '0'));
    await fill(page, 'Category', category);
    await fill(page, 'Selling price', '5');
    await fill(page, 'Buying price', '3');
    await fill(page, 'Quantity', i === 10 ? '0' : '2');
    await click(page, 'Save');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  }
  await page.getByLabel('Category filter').selectOption(category);
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await click(page, 'Next');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await expect(page.locator('tbody')).toContainText(category + ' 10');
  await click(page, 'Previous');
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await click(page, 'Next');
  await page.getByLabel('Stock status').selectOption('In stock');
  await expect(page.locator('tbody tr')).toHaveCount(10);
  await expect(page.getByRole('button', { name: 'Next', exact: true })).toBeDisabled();
});

test('credit purchases require an identified creditor and no payment account', async ({ page }) => {
  await login(page, 'owner');
  await search(page).fill('Rice');
  await click(page, 'Rice');
  await click(page, 'Add Stock');
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Settlement').selectOption('credit');
  await expect(dialog.getByLabel('Payment account')).toHaveCount(0);
  await fill(page, 'Buying price', '2');
  await fill(page, 'Quantity', '1');
  await click(page, 'Save');
  await expect(dialog.getByRole('alert')).toBeVisible();
  await fill(page, 'Creditor ID', 'demo-mill');
  await fill(page, 'Creditor name', 'Demo Mill');
  await click(page, 'Save');
  await expect(dialog).toHaveCount(0);
  await click(page, 'Rice');
  await expect(dialog).toContainText('Credit purchase');
});
