import { expect, test } from '@playwright/test';

test('landing page asks for the event code and leaks nothing', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('XMAS ’26')).toBeVisible();
  await expect(page.getByLabel('Event code')).toBeVisible();
  const body = await page.content();
  expect(body).not.toMatch(/Belasco|HALO|PABLO|REAPER/);
});

test('a bad invite link explains what to do', async ({ page }) => {
  await page.goto('/i/not-a-real-token');
  await expect(page).toHaveURL(/invite=invalid/);
  await expect(page.getByText(/isn’t working/)).toBeVisible();
});

test('names are only listed after the right event code', async ({ request }) => {
  const res = await request.post('/api/join/check', { data: { code: 'NOT-THE-CODE' } });
  expect(res.status()).toBe(401);
  expect(await res.text()).not.toMatch(/HALO|PABLO|REAPER/);
});

test('participant APIs refuse anonymous access', async ({ request }) => {
  for (const path of ['/api/p/state', '/api/p/race', '/api/p/destination', '/api/admin/leaderboard']) {
    const res = await request.get(path);
    expect(res.status()).toBe(401);
  }
});

test('admin login page renders', async ({ page }) => {
  await page.goto('/admin');
  await expect(page.getByRole('button', { name: /sign in|log in/i })).toBeVisible();
});
