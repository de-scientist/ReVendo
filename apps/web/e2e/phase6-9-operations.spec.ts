import { expect, test } from '@playwright/test';

const API_BASE = process.env.PLAYWRIGHT_API_URL ?? 'http://localhost:3001/api/v1';

test.describe('Phase 6.9 Operations & Notifications E2E', () => {
  test('unauthenticated user is redirected from /notifications and /admin/operations', async ({
    page,
  }) => {
    await page.goto('/notifications');
    await expect(page).toHaveURL(/\/login/);

    await page.goto('/admin/operations');
    await expect(page).toHaveURL(/\/login/);
  });

  test('unauthorized API access to admin operations returns 401/403', async ({ request }) => {
    const res = await request.get(`${API_BASE}/admin/operations/health`);
    expect([401, 403]).toContain(res.status());
  });
});
