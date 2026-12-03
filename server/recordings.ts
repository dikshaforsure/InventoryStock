import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Express, Request } from 'express';
import type { Pool } from 'pg';
import type { Principal } from './app.js';

const day = 86_400_000;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function commandGrant(pool: Pool, principal: Principal, item: string) {
  const { rows } = await pool.query('SELECT secret FROM command_authority WHERE singleton');
  const issued = principal.authenticatedAt;
  const signature = createHmac('sha256', rows[0].secret)
    .update(JSON.stringify([principal.tenantId,principal.userId,item,issued])).digest('hex');
  return { issued, signature };
}

export function registerRecordings(app: Express, pool: Pool,
  current: (request: Request, principal: Principal) => Promise<boolean>) {
  app.post('/api/recordings', async (req,res) => {
    const p: Principal = res.locals.principal;
    const b = req.body ?? {};
    const { itemId, baseRevision, operationId, grant, mode, cartons, loose, reason = null } = b;
    const operand = (s: unknown) => typeof s === 'string' && /^\d{0,128}$/.test(s);
    if (typeof itemId !== 'string' || itemId.length > 128 || !Number.isSafeInteger(baseRevision) || baseRevision < 1 ||
        !grant || !Number.isSafeInteger(grant.issued) || typeof grant.signature !== 'string' || !/^[0-9a-f]{64}$/.test(grant.signature) ||
        typeof operationId !== 'string' || !operationId.startsWith(grant.signature+'.') ||
        !uuid.test(operationId.slice(65)) || !['units','cartons'].includes(mode) || !operand(cartons) || !operand(loose) ||
        (mode === 'units' ? loose === '' : cartons === '' && loose === '') ||
        !(reason === null || typeof reason === 'string' && reason.length <= 512)) { res.sendStatus(400); return; }
    const original = await commandGrant(pool,{ ...p,authenticatedAt:grant.issued },itemId);
    if (!timingSafeEqual(Buffer.from(original.signature),Buffer.from(grant.signature)) ||
        p.recoveryItem && p.recoveryItem.id !== itemId) { res.sendStatus(403); return; }
    const fingerprint = digest(JSON.stringify(['record',itemId,baseRevision,mode,cartons,loose,reason,grant.issued,grant.signature]));
    const scope = [p.tenantId,p.userId,itemId];
    const db = await pool.connect();
    try {
      await db.query('BEGIN');
      await db.query(`SELECT c.count_id FROM shared_count c JOIN shared_row r
        ON r.tenant_id=c.tenant_id AND r.count_id=c.count_id
        JOIN count_assignment a ON a.tenant_id=r.tenant_id AND a.item_id=r.item_id
        WHERE r.tenant_id=$1 AND r.item_id=$3 AND a.user_id=$2 FOR UPDATE OF c`, scope);
      const result = await db.query(`SELECT i.expected_quantity,i.frozen_pack_size,i.revision+r.version_offset AS revision,
        i.stocktake_open AND c.is_open AS stocktake_open,a.assignment_active,a.can_count,c.count_id,
        c.invalidated_at
        FROM count_assignment a JOIN stocktake_item i ON i.id=a.item_id
        JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=i.id
        JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND i.id=$3 FOR UPDATE OF c,r,i,a`,scope);
      const row=result.rows[0];
      if (!row?.assignment_active || !row.can_count || !await current(req,p)) { res.sendStatus(403); return; }
      if (p.recoveryItem && p.recoveryItem.revision!==row.revision) {res.sendStatus(403);return;}
      const historical=await db.query('SELECT enabled FROM receipt_reader WHERE tenant_id=$1 AND actor=$2 AND item_id=$3 FOR SHARE',scope);
      if(!row.stocktake_open && !historical.rows[0]?.enabled){res.sendStatus(403);return;}
      const existing=await db.query(`SELECT fingerprint,outcome FROM command_outcome
        WHERE tenant_id=$1 AND actor=$2 AND operation_id=$3 AND available_until>clock_timestamp()`,[p.tenantId,p.userId,operationId]);
      if(existing.rowCount) {
        if(existing.rows[0].fingerprint!==fingerprint) res.status(409).json({ disposition:'payload-mismatch' });
        else res.json(existing.rows[0].outcome);
        return;
      }
      if (Date.now() >= grant.issued + 30*day) { res.status(410).json({ disposition:'expired',operationId }); return; }
      if (!row.stocktake_open || row.invalidated_at && grant.issued<=row.invalidated_at.getTime()) {
        const outcome={ disposition:'closed',operationId };
        await db.query('INSERT INTO command_outcome VALUES($1,$2,$3,$4,$5,$6,$7)',
          [p.tenantId,p.userId,operationId,itemId,fingerprint,outcome,new Date(grant.issued+60*day)]);
        if(!await current(req,p)){res.sendStatus(403);return;}
        await db.query('COMMIT'); res.status(409).json(outcome); return;
      }
      if (baseRevision!==row.revision) { res.status(409).json({ disposition:'pending-conflict',operationId }); return; }
      const quantity=Number(loose)+(mode==='cartons'?Number(cartons)*row.frozen_pack_size:0);
      if (!Number.isSafeInteger(quantity) || quantity>2147483647) { res.sendStatus(422); return; }
      const observation={itemId,baseRevision,mode,cartons,loose,reason,quantity};
      await db.query(`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
        VALUES($1,$2,$3,$4,$5,clock_timestamp())`,[p.tenantId,p.userId,operationId,itemId,observation]);
      await db.query('UPDATE shared_row SET quantity=$3,version_offset=version_offset+1 WHERE tenant_id=$1 AND item_id=$2',[p.tenantId,itemId,quantity]);
      const changed=await db.query('UPDATE shared_count SET cursor=cursor+1 WHERE tenant_id=$1 AND count_id=$2 RETURNING cursor',[p.tenantId,row.count_id]);
      const cursor=changed.rows[0].cursor;
      const state={itemId,revision:row.revision+1,quantity};
      const outcome={operationId,disposition:'recorded',...state,cursor,variance:quantity-row.expected_quantity};
      await db.query('INSERT INTO count_change VALUES($1,$2,$3,$4,$5)',[p.tenantId,row.count_id,cursor,itemId,state]);
      await db.query('INSERT INTO command_outcome VALUES($1,$2,$3,$4,$5,$6,$7)',
        [p.tenantId,p.userId,operationId,itemId,fingerprint,outcome,new Date(grant.issued+60*day)]);
      if (!await current(req,p)) { res.sendStatus(403); return; }
      await db.query('COMMIT');
      res.json(outcome);
    } finally { try { await db.query('ROLLBACK'); } finally { db.release(); } }
  });
  app.get('/api/operations/:operationId',async(req,res)=>{
    const p: Principal=res.locals.principal;
    const db=await pool.connect();
    try {
    await db.query('BEGIN');
    const {rows}=await db.query(`SELECT o.outcome FROM command_outcome o
      JOIN count_assignment a ON a.tenant_id=o.tenant_id AND a.user_id=o.actor AND a.item_id=o.item_id
      JOIN scoped_stocktake_item i ON i.tenant_id=o.tenant_id AND i.id=o.item_id
      JOIN receipt_reader h ON h.tenant_id=o.tenant_id AND h.actor=o.actor AND h.item_id=o.item_id
      WHERE o.tenant_id=$1 AND o.actor=$2 AND o.operation_id=$3 AND a.assignment_active AND h.enabled
      AND ($4::text IS NULL OR (a.item_id=$4 AND i.revision=$5)) AND available_until>clock_timestamp() FOR SHARE`,
      [p.tenantId,p.userId,req.params.operationId,p.recoveryItem?.id??null,p.recoveryItem?.revision??null]);
    if(!await current(req,p)){res.sendStatus(403);return;}
    if(!rows.length){res.status(404).json({disposition:'unknown'});return;}
    res.json(rows[0].outcome);
    } finally {try{await db.query('ROLLBACK');}finally{db.release();}}
  });
  app.get('/api/counts/:countId/changes',async(req,res)=>{
    const p: Principal=res.locals.principal;
    const after=req.query.after===undefined?null:Number(req.query.after);
    if(after!==null && (!Number.isSafeInteger(after)||after<0)){res.sendStatus(400);return;}
    const db=await pool.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const args=[p.tenantId,p.userId,req.params.countId,p.recoveryItem?.id??null,p.recoveryItem?.revision??null];
      const visible=`SELECT i.id FROM scoped_stocktake_item i JOIN count_assignment a ON a.item_id=i.id AND a.tenant_id=i.tenant_id
        WHERE i.tenant_id=$1 AND a.user_id=$2 AND i.stocktake=$3 AND ($4::text IS NULL OR (i.id=$4 AND i.revision=$5))
        AND a.assignment_active AND a.can_count AND i.stocktake_open`;
      const allowed=await db.query(visible+' ORDER BY i.id FOR SHARE OF a',args);
      const visibility=digest(JSON.stringify(allowed.rows));
      const count=await db.query('SELECT cursor FROM shared_count WHERE tenant_id=$1 AND count_id=$3 AND EXISTS ('+visible+')',args);
      if(!count.rowCount){res.sendStatus(403);return;}
      const cursor=count.rows[0].cursor;
      const snapshot=after===null || after>cursor || req.query.visibility!==visibility;
      const rows=snapshot ? (await db.query(`SELECT id AS "itemId",revision,official_quantity AS quantity FROM scoped_stocktake_item
        WHERE tenant_id=$1 AND id IN (${visible}) ORDER BY id`,args)).rows :
        (await db.query(`SELECT cursor,state FROM count_change WHERE tenant_id=$1 AND count_id=$3 AND cursor>$6
          AND item_id IN (${visible}) ORDER BY cursor`,[...args,after])).rows;
      if(!await current(req,p)){res.sendStatus(403);return;}
      res.json({snapshot,after,cursor,visibility,rows});
    } finally {try{await db.query('ROLLBACK');}finally{db.release();}}
  });
}
