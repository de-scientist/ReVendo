import { expect, test } from '@playwright/test';

test.describe('ReVendo Phase 6.1 Cart E2E', () => {
  test('1. Unauthenticated user visiting /cart is redirected to login', async ({ page }) => {
    await page.goto('/cart');
    await expect(page).toHaveURL(/\/login\?next=%2Fcart/);
  });

  test('2. Cart header link is present in site navigation without horizontal overflow on mobile', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/products');
    await expect(page.getByRole('link', { name: /Cart/ })).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth,
    );
    expect(overflow).toBe(false);
  });

  test('3. Authenticated buyer can add offer, update quantity, remove item, and see empty cart', async ({
    page,
    request,
  }) => {
    const email = process.env.E2E_BUYER_EMAIL;
    const password = process.env.E2E_BUYER_PASSWORD;

    let apiReady = false;
    try {
      const health = await request.get('/api/v1/health/ready');
      apiReady = health.ok();
    } catch {
      apiReady = false;
    }

    test.skip(
      !apiReady || !email || !password,
      'Requires running API server and E2E_BUYER_EMAIL / E2E_BUYER_PASSWORD test fixture.',
    );

    await page.goto('/login?next=%2Fproducts');
    await page.getByLabel(/Email address/).fill(email!);
    await page.getByLabel(/Password/).fill(password!);
    await page.getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/products/);

    const productLink = page.locator('.product-card-title a').first();
    await expect(productLink).toBeVisible();
    await productLink.click();

    const addButton = page.getByRole('button', { name: 'Add to Cart' }).first();
    await expect(addButton).toBeVisible();
    await addButton.click();

    await expect(page.getByRole('link', { name: 'View Cart' })).toBeVisible();
    await page.getByRole('link', { name: 'View Cart' }).click();
    await expect(page).toHaveURL(/\/cart/);

    const increaseBtn = page.getByRole('button', { name: /Increase quantity for/ }).first();
    await expect(increaseBtn).toBeVisible();
    await increaseBtn.click();

    const removeBtn = page.getByRole('button', { name: 'Remove' }).first();
    await expect(removeBtn).toBeVisible();
    await removeBtn.click();

    await expect(page.getByText('Your cart is empty')).toBeVisible();
  });
});
