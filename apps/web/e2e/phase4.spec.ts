import { expect, test } from '@playwright/test';

test.describe('ReVendo Phase 4 E2E Smoke & Access Control', () => {
  test('1. Public catalogue and shops pages load cleanly', async ({ page }) => {
    await page.goto('/');
    await expect(page).toHaveTitle(/ReVendo/);
    await expect(page.getByRole('link', { name: 'Catalogue', exact: true })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Shops', exact: true })).toBeVisible();

    await page.goto('/products');
    await expect(page.getByRole('heading', { name: 'Public Catalogue' })).toBeVisible();

    await page.goto('/shops');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

  test('2. Buyer header search navigates to catalogue with query', async ({ page }) => {
    await page.goto('/');
    const searchInput = page.getByLabel('Search products');
    await searchInput.fill('ThinkPad');
    await page.getByRole('button', { name: 'Search' }).click();
    await expect(page).toHaveURL(/\/products\?search=ThinkPad/);
  });

  test('3. Unauthenticated user cannot access vendor portal routes', async ({ page }) => {
    await page.goto('/vendor');
    await expect(page).toHaveURL(/\/login\?next=%2Fvendor/);

    await page.goto('/vendor/products/new');
    await expect(page).toHaveURL(/\/login\?next=%2Fvendor/);
  });

  test('4. Unauthenticated user cannot access admin portal routes', async ({ page }) => {
    await page.goto('/admin');
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);

    await page.goto('/admin/offers');
    await expect(page).toHaveURL(/\/login\?next=%2Fadmin/);
  });

  test('5. Login page renders accessible form and links', async ({ page }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in to ReVendo' })).toBeVisible();
    await expect(page.getByLabel(/Email address/)).toBeVisible();
    await expect(page.getByLabel(/Password/)).toBeVisible();
    await expect(page.getByRole('link', { name: 'Create an account' })).toBeVisible();
  });

  test('6. Mobile viewport navigation renders without horizontal overflow', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/products');
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });
});
