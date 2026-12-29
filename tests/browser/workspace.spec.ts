import { randomUUID } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';

const ownerNav = ['Overview', 'Point of Sale', 'Products & Inventory', 'Creditors', 'Accounts', 'Approvals', 'Team', 'Settings'];
const workerNav = ['Point of Sale', 'Products'];
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test.beforeEach(async ({ page }) => {
  // Keep synthetic credentials and provisioning requests on the local emulators.
  await page.route('**/*', route =>
    new URL(route.request().url()).hostname === '127.0.0.1' ? route.continue() : route.abort(),
  );
  await page.goto('/');
  await expect(page.locator('h1')).toHaveText('Sign in');
  await expect(page.locator('nav')).toHaveCount(0);
});

async function login(page: Page, uid: 'owner' | 'worker2', password = 'Demo-only-937!') {
  await page.getByLabel('Email', { exact: true }).fill(uid + '@example.test');
  await page.getByLabel('Password', { exact: true }).fill(password);
  await button(page, 'Sign in').click();
}

async function logout(page: Page) {
  await button(page, 'Log out').click();
  await expect(page.locator('h1')).toHaveText('Sign in');
  await page.reload();
  await expect(page.locator('h1')).toHaveText('Sign in');
  await expect(page.locator('nav, table')).toHaveCount(0);
}

test('rejects invalid credentials and accepts a password reset request', async ({ page }) => {
  await login(page, 'worker2', 'wrong-password');
  await expect(page.locator('form').getByRole('alert')).toContainText('Unable to sign in');
  await expect(page.locator('nav')).toHaveCount(0);
  await button(page, 'Forgot password?').click();
  await page.getByLabel('Email', { exact: true }).fill('worker2@example.test');
  await button(page, 'Send reset email').click();
  await expect(page.getByRole('status')).toContainText('check your inbox');
});

for (const width of [1440, 1024, 768, 390]) {
  test(`authenticated navigation and logout at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.setViewportSize({ width, height: 900 });
    const nav = page.getByRole('navigation');
    const visit = async (labels: string[], target: string) => {
      if (width < 1024) await button(page, 'Open menu').click();
      await expect(nav.getByRole('button')).toHaveCount(labels.length);
      for (const name of labels) {
        await expect(nav.getByRole('button', { name, exact: true })).toBeVisible();
      }
      await nav.getByRole('button', { name: target, exact: true }).click();
      await expect(page.locator('h1')).toHaveText(target === 'Products' ? 'Products & Inventory' : target);
    };
    const capture = async (name: string) => {
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await page.screenshot({ path: `artifacts/S02/${width}/${name}.png`, fullPage: true, animations: 'disabled' });
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    };

    await login(page, 'owner');
    await expect(page.locator('h1')).toHaveText('Business overview', { timeout: 15000 });
    await visit(ownerNav, 'Team');
    await expect(page.getByText('worker2@example.test', { exact: true })).toBeVisible();
    await capture('team');
    await logout(page);

    await page.evaluate(() => localStorage.setItem('star-enterprise-demo', JSON.stringify({ role: 'owner' })));
    await login(page, 'worker2');
    await expect(page.locator('h1')).toHaveText('Point of Sale', { timeout: 15000 });
    await expect(page.locator('nav button')).toHaveCount(2);
    await expect(page.getByText('owner@example.test')).toHaveCount(0);
    await capture('worker');
    await visit(workerNav, 'Products');
    await logout(page);
    expect(errors).toEqual([]);
  });
}

test('owner provisions, edits, suspends and reactivates a new worker', async ({ page }) => {
  await login(page, 'owner');
  await button(page, 'Team').click();
  await button(page, 'Add worker').click();
  const email = `qa-${randomUUID()}@example.test`;
  await page.getByLabel('Full name').fill('QA Fixture');
  await page.getByLabel('Email', { exact: true }).fill(email);
  await button(page, 'Create worker').click();
  const row = page.getByRole('row').filter({ hasText: email });
  await expect(page.getByRole('status')).toContainText('Worker created', { timeout: 30000 });
  await expect(row).toContainText('Active');
  await row.getByRole('button', { name: 'Edit' }).click();
  await page.getByLabel('Full name').fill('QA Updated');
  await button(page, 'Save changes').click();
  await expect(row).toContainText('QA Updated');
  await row.getByRole('button', { name: 'Suspend' }).click();
  await expect(row).toContainText('Suspended');
  await row.getByRole('button', { name: 'Activate' }).click();
  await expect(row).toContainText('Active');
  await expect(page.getByRole('status')).toContainText('Worker activated.');
});
