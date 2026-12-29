import { expect, test } from '@playwright/test';

const owner = [
  ['Overview', 'Business overview'], ['Point of Sale', 'Current sale'],
  ['Products & Inventory', 'Products & Inventory'], ['Creditors', 'Creditors'],
  ['Accounts', 'Accounts'], ['Approvals', 'Approvals'], ['Team', 'Team'], ['Settings', 'Settings'],
];
const phase = process.env.BASELINE === '1' ? 'baseline' : 'upgraded';

for (const width of [1440, 1024, 768, 390]) {
  test(`owner and worker screens at ${width}px`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('console', msg => { if (msg.type() === 'error') errors.push(msg.text()); });
    const size = { width, height: 900 };
    await page.setViewportSize(size);
    await page.goto('/');
    await page.waitForFunction(() => !!localStorage.getItem('star-enterprise-demo'));
    const button = (name: string) => page.getByRole('button', { name, exact: true });
    const navigate = async (name: string) => {
      if (width < 1024) await page.locator('header button').first().click();
      await page.locator('nav').getByRole('button', { name: new RegExp('^' + name) }).click();
    };
    const capture = async (id: string, heading: string) => {
      await expect(page.getByRole('heading', { name: heading, exact: true })).toBeVisible();
      await page.evaluate(() => document.fonts.ready.then(() => true));
      await expect(page.getByText('Previewing the worker workspace')).toHaveCount(0);
      await page.waitForTimeout(1800); // Allow Recharts' initial animation to settle.
      const image = await page.screenshot({ path: `artifacts/M00.1/${phase}/${width}/${id}.png`, fullPage: true, animations: 'disabled' });
      if (phase === 'upgraded' && process.env.COMPARE_BASELINE === '1') {
        expect.soft(image).toMatchSnapshot([String(width), id + '.png'], { maxDiffPixels: 0 });
      }
      expect.soft(await page.evaluate(() => document.documentElement.scrollWidth), id).toBeLessThanOrEqual(width);
    };
    for (const [name, heading] of owner) {
      await navigate(name);
      await capture('owner-' + name.toLowerCase().replace(/[^a-z]+/g, '-'), heading);
    }
    // The prototype hides its role preview below 640px.
    if (width < 640) await page.setViewportSize({ ...size, width: 768 });
    await page.locator('header select').selectOption({ label: 'Worker' });
    await page.setViewportSize(size);
    await expect(page.locator('nav button')).toHaveCount(2);
    await capture('worker-pos', 'Current sale');
    await page.reload();
    await expect(page.locator('nav button')).toHaveCount(2);
    await expect(page.getByRole('heading', { name: 'Current sale' })).toBeVisible();
    await button('Record expense').click();
    await capture('worker-expense', 'Record expense');
    await button('Cancel').click();
    await navigate('Products');
    await capture('worker-products', 'Products & Inventory');
    await button('My requests').click();
    await expect(button('Catalogue')).toBeVisible();
    await capture('worker-requests', 'Products & Inventory');
    await button('Catalogue').click();
    await button('Add product').click();
    await capture('worker-product', 'Request a new product');
    await button('Cancel').click();
    await button('Add stock').click();
    await capture('worker-stock', 'Request stock addition');
    expect(errors).toEqual([]);
  });
}
