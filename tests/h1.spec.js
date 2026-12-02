import { test, expect } from '@playwright/test';
import pg from 'pg';

test('H1-A · AC-02 · carton preview leaves official quantity blank', async ({ page }) => {
  await page.goto('/');
  await expect(page.getByText('Expected quantity 30 · 12 units per carton')).toBeVisible();
  await page.getByLabel('Cartons', { exact: true }).fill('2');
  await page.getByLabel('Loose units').fill('3');
  await expect(page.getByLabel('Preview')).toHaveText('27');
  await expect(page.getByLabel('Official quantity')).toBeEmpty();
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const { rows } = await pool.query("SELECT official_quantity FROM stocktake_item WHERE id = 'fixture-item'");
    expect(rows).toEqual([{ official_quantity: null }]);
  } finally {
    await pool.end();
  }
});
