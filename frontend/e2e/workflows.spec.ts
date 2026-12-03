import { expect, test, type Page } from '@playwright/test';

async function login(page: Page, user: string) {
  await page.goto('/login');
  await page.fill('#email', `${user}@propertysphere.dev`);
  await page.fill('#password', 'Password@123');
  await page.click('button[type=submit]');
  await page.waitForURL('**/dashboard');
}

test('login validates input and rejects bad credentials', async ({ page }) => {
  await page.goto('/login');
  await page.click('button[type=submit]');
  await expect(page.getByText('Enter a valid email')).toBeVisible();
  await page.fill('#email', 'owner@propertysphere.dev');
  await page.fill('#password', 'wrong-password');
  await page.click('button[type=submit]');
  await expect(page.getByText('Invalid email or password')).toBeVisible();
});

test('public visitor can search listings and open details', async ({ page }) => {
  await page.goto('/listings');
  await expect(page.getByTestId('listing-card').first()).toBeVisible();
  await page.getByLabel('City').selectOption('Mumbai');
  await page.getByRole('button', { name: 'Apply filters' }).click();
  await expect(page.getByTestId('listing-card').first()).toContainText('Mumbai');
  await page.getByTestId('listing-card').first().click();
  await expect(page.getByRole('button', { name: 'Sign in to apply' })).toBeVisible();
});

test('owner dashboard shows KPIs and analytics', async ({ page }) => {
  await login(page, 'owner');
  await expect(page.getByText('Occupancy').first()).toBeVisible();
  await page.getByRole('link', { name: 'Analytics' }).click();
  await expect(page.getByText('Property performance')).toBeVisible();
});

test('role-based UI: tenant cannot use user management', async ({ page }) => {
  await login(page, 'tenant');
  await expect(page.getByRole('link', { name: 'User Management' })).toHaveCount(0);
  await page.goto('/users');
  await expect(page.getByText('Administrators only')).toBeVisible();
});

test('lease activation journey: prospect signs + pays deposit, broker activates', async ({ browser }) => {
  const p = await (await browser.newContext()).newPage();
  await login(p, 'prospect');
  await p.getByRole('link', { name: 'Review lease' }).click();
  await p.getByRole('button', { name: 'Sign lease (sandbox)' }).click();
  await expect(p.getByText('Signature: Signed')).toBeVisible();
  await p.getByRole('button', { name: /Pay deposit/ }).click();
  await p.getByRole('button', { name: 'Pay securely' }).click();
  await expect(p.getByText(/Payment confirmed/)).toBeVisible();
  await p.getByRole('button', { name: 'Done' }).click();

  const b = await (await browser.newContext()).newPage();
  await login(b, 'broker');
  await b.getByRole('link', { name: 'Leases' }).click();
  await b.getByRole('tab', { name: 'Awaiting signature' }).click();
  await b.getByRole('link', { name: 'Skyline Residences' }).first().click();
  await b.getByRole('button', { name: 'Activate lease' }).click();
  await expect(b.getByText('Lease activated. Rent schedule generated.')).toBeVisible();
  await expect(b.locator('table').getByText('Pending').first()).toBeVisible();
});

test('tenant pays rent with an idempotent sandbox payment', async ({ page }) => {
  await login(page, 'tenant');
  await page.goto('/payments');
  await page.getByRole('button', { name: /Pay now/ }).first().click();
  await page.getByRole('button', { name: 'Pay securely' }).click();
  await expect(page.getByText(/Payment confirmed/)).toBeVisible();
});

test('tenant raises a maintenance request', async ({ page }) => {
  await login(page, 'tenant');
  await page.goto('/maintenance');
  await page.getByRole('button', { name: 'New request' }).click();
  await page.fill('#mt', 'Balcony door handle loose');
  await page.fill('#md', 'The balcony door handle wobbles and is about to come off.');
  await page.getByRole('button', { name: 'Submit request' }).click();
  await expect(page.getByText('Balcony door handle loose')).toBeVisible();
});
