import { test, expect, type Page } from '@playwright/test';

const button = (p: Page, name: string) => p.getByRole('button', { name, exact: true });
const bell = (p: Page) => p.getByRole('button', { name: /^Notifications,/ });
const dialog = (p: Page) => p.getByRole('dialog');
const name = 'S03 Cinnamon';
async function login(p: Page, uid: string) {
  await p.route('**/*', (r) =>
    new URL(r.request().url()).hostname === '127.0.0.1' ? r.continue() : r.abort(),
  );
  await p.goto('/');
  await p.getByLabel('Email', { exact: true }).fill(uid + '@example.test');
  await p.getByLabel('Password', { exact: true }).fill('Demo-only-937!');
  await button(p, 'Sign in').click();
  await expect(bell(p)).toBeVisible({ timeout: 20000 });
}
async function visit(p: Page, label: string) {
  if (p.viewportSize()!.width < 1024) await button(p, 'Open menu').click();
  await button(p, label).click();
}
async function propose(p: Page, stock = false) {
  if (stock) {
    await button(p, name).click();
    await button(p, 'Add Stock').click();
  } else {
    await button(p, 'Add Product').click();
    await dialog(p).getByLabel('Name', { exact: true }).fill(name);
    await dialog(p).getByLabel('Category').fill('Spices');
    await dialog(p).getByLabel('SKU').fill('CIN-S03');
    await dialog(p).getByLabel('Selling price').fill('6.25');
  }
  await dialog(p)
    .getByLabel('Buying price')
    .fill(stock ? '4.50' : '3.50');
  await dialog(p).getByLabel('Quantity').fill('2');
  await button(p, 'Submit request').click();
  await expect(dialog(p)).toHaveCount(0);
}
async function incoming(p: Page, kind: string) {
  await expect(bell(p)).toHaveAccessibleName('Notifications, 1 unread');
  await bell(p).click();
  await expect(dialog(p)).toContainText(kind);
  expect(await dialog(p).evaluate((d) => d.scrollWidth <= d.clientWidth)).toBe(true);
  await button(p, 'Mark as read').click();
  await expect(dialog(p)).toContainText('Read');
  await dialog(p)
    .getByRole('button', { name: new RegExp(kind) })
    .first()
    .click();
  await expect(p.getByRole('heading', { name: 'Approvals' })).toBeVisible();
  await expect(p.locator('button[aria-expanded=true]').filter({ hasText: name })).toContainText(
    'Demo worker1',
  );
  await expect(button(p, 'Approve')).toBeVisible();
  expect(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function history(p: Page) {
  await visit(p, 'Products & Inventory');
  await button(p, name).click();
  await expect(dialog(p)).toContainText('Inventory valuation · USD 16.00');
  await expect(dialog(p)).toContainText('Settlement blocked');
  await expect(dialog(p)).toContainText('2 → 4');
  const snapshot = await dialog(p).innerText();
  await button(p, 'Close').click();
  return snapshot;
}

test('two identities review live product and stock requests and persist private notifications', async ({
  page: owner,
  browser,
}) => {
  const worker = await browser.newPage({
    baseURL: 'http://127.0.0.1:3311',
    viewport: { width: 390, height: 812 },
  });
  const calls: string[] = [];
  worker.on('request', (r) => {
    if (r.url().includes(':8080')) calls.push(r.url() + (r.postData() || ''));
  });
  await login(worker, 'worker1');
  await visit(worker, 'Products');
  await expect(worker.locator('nav')).not.toContainText('Approvals');
  let reviews = 0;
  owner.on('request', (r) => {
    if (r.method() === 'POST' && r.url().endsWith('/reviewApproval')) reviews++;
  });
  await login(owner, 'owner');
  await expect(button(owner, 'Approvals')).toContainText('2');
  await propose(worker);
  await incoming(owner, 'New product · Submitted');
  await expect(button(owner, 'Approvals')).toContainText('3');
  await expect(owner.getByText(/Buying price · USD 3.50/)).toBeVisible();
  await owner.getByLabel('Private review notes').fill('Owner-only cinnamon note');
  await button(owner, 'Approve').evaluate((b: HTMLButtonElement) => {
    b.click();
    b.click();
  });
  await expect(owner.getByText('Request approved.')).toBeVisible();
  await expect(button(owner, 'Approvals')).toContainText('2');
  expect(reviews).toBe(1);
  await owner.getByRole('button', { name: /^Approved \(/ }).click();
  await owner.getByRole('button', { name: /New product · S03 Cinnamon/ }).click();
  await expect(owner.getByText(/Private notes · Owner-only cinnamon note/)).toBeVisible();
  await visit(owner, 'Products & Inventory');
  for (const p of [owner, worker])
    await expect(p.getByRole('row').filter({ hasText: name })).toContainText('2 each');
  await propose(worker, true);
  await owner.setViewportSize({ width: 375, height: 812 });
  await incoming(owner, 'Stock addition · Submitted');
  await expect(owner.getByText(/Buying price · USD 4.50/)).toBeVisible();
  await button(owner, 'Approve').click();
  await expect(owner.getByText('Request approved.')).toBeVisible();
  const before = await history(owner);
  await expect(worker.getByRole('row').filter({ hasText: name })).toContainText('4 each');
  await expect(bell(worker)).toHaveAccessibleName('Notifications, 2 unread');
  await bell(worker).click();
  await expect(dialog(worker)).toContainText('Stock addition · Approved');
  await button(worker, 'Mark all as read').click();
  await expect(button(worker, 'Mark all as read')).toHaveCount(0);
  await button(worker, 'Close').click();
  await worker.reload();
  await login(worker, 'worker1');
  await bell(worker).click();
  await expect(dialog(worker).getByText('Read', { exact: true })).toHaveCount(2);
  await dialog(worker)
    .getByRole('button', { name: /Stock addition · Approved/ })
    .click();
  await propose(worker, true);
  await incoming(owner, 'Stock addition · Submitted');
  await button(owner, 'Reject').click();
  await button(owner, 'Confirm rejection').click();
  await expect(owner.getByText(/at least three/)).toBeVisible();
  await owner.getByLabel(/Rejection reason/).fill('Already received');
  await button(owner, 'Confirm rejection').click();
  await expect(owner.getByText('Request rejected.')).toBeVisible();
  await owner.getByRole('button', { name: /^Rejected / }).click();
  await owner.getByRole('button', { name: /Add stock · S03 Cinnamon/ }).click();
  await expect(owner.getByText('Reason · Already received')).toBeVisible();
  await expect(owner.getByText(/^Reviewed ·/)).toBeVisible();
  await expect(owner.getByText(/Settlement blocked/)).toHaveCount(0);
  await expect(bell(worker)).toHaveAccessibleName('Notifications, 1 unread');
  await bell(worker).click();
  await dialog(worker)
    .getByRole('button', { name: /Stock addition · Rejected/ })
    .click();
  await expect(worker.getByText('Already received')).toBeVisible();
  await expect(worker.locator('body')).not.toContainText(/Owner-only cinnamon note|valuation|average cost/i);
  expect(calls.join('')).toContain('notifications');
  expect(calls.join('')).not.toMatch(
    /approvalDetails|stockPurchases|stockMovements|productFinancials|financialAccounts/,
  );
  expect(await history(owner)).toBe(before);
  await worker.close();
});
