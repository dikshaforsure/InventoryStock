import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import pg from 'pg';
import { sessionKey } from '../dist/server/sessions.js';
import { createTenantDeletionChallenge, confirmTenantDeletion } from './tenant-deletion.mjs';

if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL must point to the disposable production-migration test database');
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 6 });
after(async () => pool.end());

async function createTenant(id, displayName) {
  await pool.query('INSERT INTO production_tenant(id,display_name) VALUES ($1,$2)', [id,displayName]);
}
async function createAccount(tenantId, userId, subject, role = 'counter') {
  await pool.query(
    'INSERT INTO production_account(tenant_id,user_id,issuer,subject,role) VALUES ($1,$2,$3,$4,$5)',
    [tenantId,userId,'https://issuer.example.test',subject,role]);
  if (role === 'coordinator') {
    await pool.query('INSERT INTO count_coordinator(tenant_id,actor) VALUES ($1,$2)', [tenantId,userId]);
  }
}
async function sessionFor(tenantId, userId) {
  const principal = {
    tenantId,
    userId,
    authenticatedAt: Date.now() - 1_000,
    sessionId: randomUUID(),
    reauthenticatedAt: Date.now() - 2_000
  };
  await pool.query(
    'INSERT INTO auth_session(session_key,tenant_id,user_id,authenticated_at,first_seen) VALUES ($1,$2,$3,$4,$5)',
    [sessionKey(principal),tenantId,userId,principal.authenticatedAt,Date.now()]);
  return principal;
}
async function createCount(tenantId, countId, itemId, catalogId, assignedUser, existingCount = false) {
  if (!existingCount) {
    await pool.query(
      'INSERT INTO shared_count(tenant_id,count_id,name,created_by) VALUES ($1,$2,$3,$4)',
      [tenantId,countId,'Count ' + countId,assignedUser]);
  }
  await pool.query(
    'INSERT INTO stocktake_item(id,stocktake,shelf,item,expected_quantity,frozen_pack_size,catalog_item_id) ' +
    'VALUES ($1,$2,$3,$4,20,10,$5)',
    [itemId,countId,'Aisle 1','Item ' + itemId,catalogId]);
  await pool.query(
    'INSERT INTO shared_row(tenant_id,count_id,item_id,quantity) VALUES ($1,$2,$3,NULL)',
    [tenantId,countId,itemId]);
  await pool.query(
    'INSERT INTO count_assignment(tenant_id,user_id,item_id) VALUES ($1,$2,$3)',
    [tenantId,assignedUser,itemId]);
}

async function seedTargetInventory() {
  const tenant = 'purge-target';
  await createTenant(tenant, 'Warehouse Alpha');
  await createAccount(tenant,'coordinator','subject-coordinator','coordinator');
  await createAccount(tenant,'counter-one','subject-counter');
  const coordinator = await sessionFor(tenant,'coordinator');
  const memberSession = await sessionFor(tenant,'counter-one');
  await pool.query("UPDATE production_account SET enabled=false WHERE tenant_id=$1 AND user_id='counter-one'", [tenant]);
  const disabledSession = {
    tenantId: tenant, userId: 'counter-one', authenticatedAt: Date.now(),
    sessionId: randomUUID()
  };
  await assert.rejects(
    pool.query(
      'INSERT INTO auth_session(session_key,tenant_id,user_id,authenticated_at,first_seen) VALUES ($1,$2,$3,$4,$5)',
      [sessionKey(disabledSession),tenant,'counter-one',disabledSession.authenticatedAt,Date.now()]
    ),
    error => error.code === '23514'
  );
  await pool.query("UPDATE production_account SET enabled=true WHERE tenant_id=$1 AND user_id='counter-one'", [tenant]);
  await pool.query('INSERT INTO session_revocation(tenant_id,user_id,revoked_through) VALUES ($1,$2,$3)',
    [tenant,'counter-one',Date.now()]);
  await pool.query(
    "INSERT INTO production_device(tenant_id,label,code_hash,code_expires_at) VALUES ($1,$2,$3,now()+interval '1 hour')",
    [tenant,'scanner-one','1'.repeat(64)]);
  await pool.query(
    'INSERT INTO production_invite(tenant_id,email,user_id,invited_by) VALUES ($1,$2,$3,$4)',
    [tenant,'pending@example.test','pending-user','coordinator']);
  await pool.query(
    'INSERT INTO production_workspace(tenant_id,user_id,key,label,route,state,device,version) ' +
    'VALUES ($1,$2,$3,$4,$5,$6::jsonb,$7,1)',
    [tenant,'counter-one','home','Saved draft','/','{"draft":"local-state"}','test-device']);
  await pool.query(
    'INSERT INTO production_editor(tenant_id,user_id,key,holder,device) VALUES ($1,$2,$3,$4,$5)',
    [tenant,'counter-one','count-editor',randomUUID(),'test-device']);
  await pool.query(
    "INSERT INTO production_account_retirement(tenant_id,user_id,role,removed_by) VALUES ($1,$2,'counter',$3)",
    [tenant,'former-counter','coordinator']);
  await pool.query(
    "INSERT INTO session_command(tenant_id,actor,operation_id,kind,fingerprint,outcome,available_until) " +
    "VALUES ($1,$2,$3,'sign-out',$4,$5::jsonb,now()+interval '1 day')",
    [tenant,'counter-one','signout-op','a'.repeat(64),'{"disposition":"signed-out"}']);

  await pool.query(
    'INSERT INTO catalog_item(id,pack_size,tenant_id,name,shelf,on_hand,local_code) VALUES ($1,10,$2,$3,$4,20,$5)',
    ['target-catalog',tenant,'Target bolts','Aisle 1','target-bolts']);
  await pool.query(
    'INSERT INTO catalog_item(id,pack_size,name,shelf,on_hand) VALUES ($1,6,$2,$3,8)',
    ['global-catalog','Shared washers','Global shelf']);
  await createCount(tenant,'target-count','target-line','target-catalog','counter-one');
  await createCount(tenant,'target-count','target-global-line','global-catalog','counter-one',true);

  await pool.query(
    'INSERT INTO item_acknowledgment(tenant_id,user_id,item_id,item_revision) VALUES ($1,$2,$3,1)',
    [tenant,'counter-one','target-line']);
  const source = randomUUID();
  const state = JSON.stringify({ schemaVersion:1,itemId:'target-line',itemVersion:1,source,generation:1 });
  await pool.query(
    'INSERT INTO private_checkpoint(tenant_id,user_id,source,generation,item_id,state) VALUES ($1,$2,$3,1,$4,$5::jsonb)',
    [tenant,'counter-one',source,'target-line',state]);
  await pool.query(
    'INSERT INTO checkpoint_generation(tenant_id,user_id,source,generation,item_id,state) VALUES ($1,$2,$3,1,$4,$5::jsonb)',
    [tenant,'counter-one',source,'target-line',state]);
  await pool.query(
    'INSERT INTO receipt_reader(tenant_id,actor,item_id) VALUES ($1,$2,$3)',
    [tenant,'counter-one','target-line']);
  await pool.query(
    'INSERT INTO command_outcome(tenant_id,actor,operation_id,item_id,fingerprint,outcome,available_until) ' +
    "VALUES ($1,$2,$3,$4,$5,$6::jsonb,now()+interval '1 day')",
    [tenant,'counter-one','record-op','target-line','b'.repeat(64),'{"ok":true}']);
  await pool.query(
    'INSERT INTO count_change(tenant_id,count_id,cursor,item_id,state) VALUES ($1,$2,1,$3,$4::jsonb)',
    [tenant,'target-count','target-line','{"quantity":10}']);
  const event = await pool.query(
    'INSERT INTO record_event(item_id,tenant_id,actor,operation_id,observation,recorded_at) ' +
    "VALUES ($1,$2,$3,$4,$5::jsonb,now()) RETURNING id",
    ['target-line',tenant,'counter-one','event-op','{"quantity":10,"reason":"Verified"}']);
  await pool.query(
    "INSERT INTO record_event(item_id,actor,observation) VALUES ($1,'legacy-counter','{\"quantity\":9}')",
    ['target-line']);
  await pool.query(
    'UPDATE shared_row SET quantity=10,official_event=$3 WHERE tenant_id=$1 AND item_id=$2',
    [tenant,'target-line',event.rows[0].id]);
  const conflict = await pool.query(
    'INSERT INTO count_conflict(tenant_id,item_id,version,selected_event,resolved_by,resolved_at) ' +
    'VALUES ($1,$2,1,$3,$4,now()) RETURNING id',
    [tenant,'target-line',event.rows[0].id,'coordinator']);
  await pool.query(
    'INSERT INTO conflict_observation(conflict_id,event_id) VALUES ($1,$2)',
    [conflict.rows[0].id,event.rows[0].id]);
  await pool.query(
    'INSERT INTO count_reviewer(tenant_id,count_id,actor,delegated_by) VALUES ($1,$2,$3,$4)',
    [tenant,'target-count','reviewer-one','coordinator']);
  await pool.query(
    'INSERT INTO conflict_resolver(tenant_id,count_id,actor,delegated_by) VALUES ($1,$2,$3,$4)',
    [tenant,'target-count','resolver-one','coordinator']);
  await pool.query(
    "INSERT INTO count_command(tenant_id,actor,operation_id,kind,count_id,fingerprint,outcome,available_until) " +
    "VALUES ($1,$2,$3,'create',$4,$5,$6::jsonb,now()+interval '1 day')",
    [tenant,'coordinator','create-op','target-count','c'.repeat(64),'{"countId":"target-count"}']);
  await pool.query(
    "UPDATE shared_count SET status='submitted',revision=2,is_open=false WHERE tenant_id=$1 AND count_id=$2",
    [tenant,'target-count']);
  await pool.query(
    "UPDATE shared_count SET status='approved',revision=3 WHERE tenant_id=$1 AND count_id=$2",
    [tenant,'target-count']);
  await pool.query(
    "INSERT INTO count_transition(tenant_id,count_id,actor,operation_id,kind,from_status,to_status,revision) " +
    "VALUES ($1,$2,$3,$4,'approve','submitted','approved',3)",
    [tenant,'target-count','reviewer-one','approve-op']);
  const report = await pool.query(
    'SELECT line_count FROM approved_report WHERE tenant_id=$1 AND count_id=$2',
    [tenant,'target-count']);
  assert.deepEqual(report.rows, [{ line_count: 2 }]);
  const conflictObservations = (await pool.query(
    'SELECT o.conflict_id, o.event_id FROM conflict_observation o ' +
    'JOIN count_conflict f ON f.id=o.conflict_id WHERE f.tenant_id=$1',
    [tenant])).rows;
  return { tenant, coordinator, memberSession, conflictObservations };
}

async function countForTenant(table, tenantId) {
  const result = await pool.query('SELECT count(*)::int AS n FROM public.' + table + ' WHERE tenant_id=$1', [tenantId]);
  return result.rows[0].n;
}

test('permanent purge removes the whole inventory atomically, frees verified identities, and preserves other tenants/global catalog', async () => {
  const { tenant, coordinator, conflictObservations } = await seedTargetInventory();
  const keep = 'purge-keep';
  await createTenant(keep,'Warehouse Beta');
  await createAccount(keep,'keep-user','subject-keep');
  await pool.query(
    'INSERT INTO catalog_item(id,pack_size,tenant_id,name,shelf,on_hand,local_code) VALUES ($1,8,$2,$3,$4,16,$5)',
    ['keep-catalog',keep,'Keep stock','Aisle 9','keep-stock']);
  await createCount(keep,'keep-count','keep-line','keep-catalog','keep-user');

  const challenge = await createTenantDeletionChallenge(pool, coordinator);
  assert.equal(challenge.inventoryName,'Warehouse Alpha');
  await assert.rejects(
    confirmTenantDeletion(pool, { ...coordinator, userId:'not-coordinator' }, {
      token:challenge.token, inventoryName:challenge.inventoryName, acknowledged:true
    }),
    /active Coordinator|sign in again/i
  );
  const mismatch = await confirmTenantDeletion(pool, coordinator, {
    token:challenge.token, inventoryName:'warehouse alpha', acknowledged:true
  });
  assert.deepEqual(
    { deleted:mismatch.deleted, mismatch:mismatch.mismatch, attemptsRemaining:mismatch.attemptsRemaining },
    { deleted:false, mismatch:true, attemptsRemaining:4 }
  );
  assert.equal((await pool.query('SELECT 1 FROM production_tenant WHERE id=$1',[tenant])).rowCount,1);

  const deleted = await confirmTenantDeletion(pool, coordinator, {
    token:challenge.token, inventoryName:challenge.inventoryName, acknowledged:true
  });
  assert.deepEqual(deleted,{deleted:true,inventoryName:'Warehouse Alpha'});
  assert.equal((await pool.query('SELECT 1 FROM production_tenant WHERE id=$1',[tenant])).rowCount,0);

  const scoped = [
    'production_tenant_deletion_challenge','production_account','production_device','production_invite',
    'production_workspace','production_editor','production_account_retirement','auth_session',
    'session_revocation','session_command','shared_count','shared_row','count_assignment',
    'item_acknowledgment','private_checkpoint','checkpoint_generation','receipt_reader','command_outcome',
    'count_change','count_conflict','conflict_resolver','count_coordinator',
    'count_reviewer','count_command','count_transition','approved_report','approved_report_line',
    'delegation_event','record_event'
  ];
  for (const table of scoped) assert.equal(await countForTenant(table,tenant),0,table);
  for (const observation of conflictObservations) {
    assert.equal((await pool.query(
      'SELECT 1 FROM conflict_observation WHERE conflict_id=$1 AND event_id=$2',
      [observation.conflict_id,observation.event_id])).rowCount,0);
  }
  assert.equal((await pool.query("SELECT 1 FROM stocktake_item WHERE id IN ('target-line','target-global-line')")).rowCount,0);
  assert.equal((await pool.query("SELECT 1 FROM catalog_item WHERE id='target-catalog'")).rowCount,0);
  assert.equal((await pool.query("SELECT 1 FROM catalog_item WHERE id='global-catalog' AND tenant_id IS NULL")).rowCount,1);
  await assert.rejects(
    pool.query(
      'INSERT INTO auth_session(session_key,tenant_id,user_id,authenticated_at,first_seen) VALUES ($1,$2,$3,$4,$5)',
      [sessionKey(coordinator),tenant,'coordinator',coordinator.authenticatedAt,Date.now()]
    ),
    error => error.code === '23514'
  );
  assert.equal((await pool.query("SELECT 1 FROM production_tenant WHERE id=$1",[keep])).rowCount,1);
  assert.equal((await pool.query("SELECT 1 FROM shared_row WHERE tenant_id=$1 AND item_id='keep-line'",[keep])).rowCount,1);
  assert.equal((await pool.query("SELECT 1 FROM catalog_item WHERE id='keep-catalog'")).rowCount,1);

  // The old verified identity mapping is gone, so its Google identity is available for a new inventory.
  await createTenant('purge-next','Warehouse Gamma');
  await pool.query(
    "INSERT INTO production_account(tenant_id,user_id,issuer,subject,role) " +
    "VALUES ('purge-next','coordinator','https://issuer.example.test','subject-coordinator','coordinator')");
  await pool.query("INSERT INTO count_coordinator(tenant_id,actor) VALUES ('purge-next','coordinator')");
  assert.equal((await pool.query(
    "SELECT 1 FROM production_account WHERE issuer='https://issuer.example.test' AND subject='subject-coordinator'"
  )).rowCount,1);
});

test('ambiguous item ownership aborts the purge without touching either inventory', async () => {
  const target = 'purge-shared-a';
  const other = 'purge-shared-b';
  await createTenant(target,'Shared inventory A');
  await createTenant(other,'Shared inventory B');
  await createAccount(target,'coordinator-a','subject-shared-a','coordinator');
  await createAccount(other,'coordinator-b','subject-shared-b','coordinator');
  const coordinator = await sessionFor(target,'coordinator-a');
  await createCount(target,'shared-count','shared-line',null,'coordinator-a');
  await pool.query(
    "INSERT INTO shared_count(tenant_id,count_id,name) VALUES ($1,'shared-count','Shared inventory B')",
    [other]);
  await pool.query(
    "INSERT INTO shared_row(tenant_id,count_id,item_id) VALUES ($1,'shared-count','shared-line')",
    [other]);
  const challenge = await createTenantDeletionChallenge(pool,coordinator);
  await assert.rejects(
    confirmTenantDeletion(pool,coordinator,{
      token:challenge.token,inventoryName:challenge.inventoryName,acknowledged:true
    }),
    /also referenced by another inventory/i
  );
  assert.equal((await pool.query('SELECT 1 FROM production_tenant WHERE id=$1',[target])).rowCount,1);
  assert.equal((await pool.query('SELECT 1 FROM production_tenant WHERE id=$1',[other])).rowCount,1);
  assert.equal((await pool.query(
    "SELECT 1 FROM shared_row WHERE item_id='shared-line' AND tenant_id IN ($1,$2)",[target,other]
  )).rowCount,2);
});
