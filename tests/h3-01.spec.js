import { expect, test } from '@playwright/test';
import pg from 'pg';

test('H3-01 queues offline and reconciles a lost committed response by its original ID', async ({page, context}) => {
  const db = new pg.Pool({connectionString:process.env.DATABASE_URL});
  try {
    await page.goto('/');
    const record = page.getByRole('button', {name:'Record Count', exact:true});
    await page.getByLabel('Cartons', {exact:true}).fill('2');
    await page.getByLabel('Loose units', {exact:true}).fill('3');
    await expect(record).toBeEnabled();
    await context.setOffline(true);
    await record.click();
    await expect(page.getByRole('status', {name:'Recording status'})).toHaveText('Record Count queued on this device.');
    expect((await db.query('SELECT count(*)::int AS events FROM record_event')).rows[0].events).toBe(0);
    await context.setOffline(false);
    const rejectedPublication=page.waitForResponse(response =>
      response.url().endsWith('/api/checkpoints') && response.request().method()==='PUT');
    await page.getByRole('button', {name:'Sync saved draft'}).click();
    const publication=await rejectedPublication;
    expect(publication.status()).toBe(409);
    const {source,generation}=publication.request().postDataJSON().checkpoint;
    const matchingHead=await db.query('SELECT 1 FROM private_checkpoint WHERE source=$1 AND generation=$2',
      [source,generation]);
    expect(matchingHead.rowCount).toBe(0);
    let operationId;
    await page.route('**/api/recordings', async route => {
      operationId=route.request().postDataJSON().operationId;
      const result=await route.fetch();
      expect(result.status()).toBe(200);
      await route.abort();
    });
    expect((await db.query('SELECT count(*)::int AS events FROM record_event')).rows[0].events).toBe(0);
    await page.getByRole('button', {name:'Send recording'}).click();
    await expect(page.getByRole('status', {name:'Recording status'})).toContainText('Check its outcome');
    await page.getByRole('button', {name:'Check outcome'}).click();
    await expect(page.getByRole('status', {name:'Recording status'})).toHaveText('Server confirmed Record Count.');
    await expect(page.getByLabel('Official quantity', {exact:true})).toHaveText('27');
    await page.getByRole('button', {name:'Sync saved draft'}).click();
    await expect(page.getByRole('status', {name:'Device sync'})).toHaveText('Synced and available on other devices');
    const {rows}=await db.query('SELECT operation_id, observation FROM record_event');
    expect(rows).toEqual([{operation_id:operationId,observation:expect.objectContaining({quantity:27,baseRevision:1})}]);
    await page.getByRole('button', {name:'Refresh shared count'}).click();
    await expect(page.getByText(/Shared official quantity 27/)).toBeVisible();
    await page.unroute('**/api/recordings');
    await page.getByLabel('Loose units', {exact:true}).fill('4');
    await record.click();
    await expect(page.getByRole('status', {name:'Recording status'})).toHaveText('Record Count queued on this device.');
    await page.getByRole('button', {name:'Send recording'}).click();
    await expect(page.getByLabel('Official quantity', {exact:true})).toHaveText('28');
    await page.getByRole('button', {name:'Sync saved draft'}).click();
    await expect(page.getByRole('status', {name:'Device sync'})).toHaveText('Synced and available on other devices');
    const events=await db.query('SELECT observation FROM record_event ORDER BY id');
    expect(events.rows.map(row=>row.observation.quantity)).toEqual([27,28]);
  } finally {
    await db.end();
  }
});
