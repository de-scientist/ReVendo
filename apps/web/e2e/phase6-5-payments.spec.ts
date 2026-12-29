import { test, expect } from '@playwright/test';

const API_BASE = process.env.E2E_API_BASE_URL ?? 'http://127.0.0.1:3001/api/v1';

test.describe('Phase 6.5 Payment Verification & Reconciliation E2E', () => {
  test('unauthenticated visitor cannot access /admin/payments and webhook rejects invalid payload', async ({
    page,
    request,
  }) => {
    await page.goto('/admin/payments');
    await expect(page).toHaveURL(/\/login/);

    const badWebhook = await request.post(`${API_BASE}/payments/webhooks/mpesa`, {
      data: { invalid: true },
    });
    expect(badWebhook.status()).toBe(400);
  });

  test('unauthenticated caller cannot initiate payment or read buyer payment status', async ({
    request,
  }) => {
    const statusRes = await request.get(`${API_BASE}/orders/groups/nonexistent/payment`);
    expect(statusRes.status()).toBe(401);

    const initRes = await request.post(`${API_BASE}/payments/intents`, {
      data: { checkoutGroupId: 'nonexistent', paymentMethod: 'SIMULATION' },
    });
    expect([401, 403]).toContain(initRes.status());
  });
});
