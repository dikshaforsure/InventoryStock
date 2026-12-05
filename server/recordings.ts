import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import type { Express, Request } from 'express';
import type { Pool, PoolClient } from 'pg';
import type { Principal } from './app.js';
import { availableUntil, classify } from './commands.js';
import { explained } from './lifecycle.js';
import { grantPrincipal, hostedPolicy } from './policy.js';

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;
const digest = (value: string) => createHash('sha256').update(value).digest('hex');

export async function commandGrant(pool: Pool, principal: Principal, item: string) {
  const { rows } = await pool.query('SELECT secret FROM command_authority WHERE singleton');
  const issued = principal.authenticatedAt;
  const signature = createHmac('sha256', rows[0].secret)
    .update(JSON.stringify([principal.tenantId,principal.userId,item,issued])).digest('hex');
  return { issued, signature };
}

async function verifyGrant(pool: Pool, principal: Principal, itemId: string, operationId: unknown, grant: any) {
  if (!grant || !Number.isSafeInteger(grant.issued) || typeof grant.signature !== 'string' ||
      !/^[0-9a-f]{64}$/.test(grant.signature) || typeof operationId !== 'string' ||
      !operationId.startsWith(grant.signature + '.') || !uuid.test(operationId.slice(65))) return false;
  const original = await commandGrant(pool,{...principal,authenticatedAt:grant.issued},itemId);
  return timingSafeEqual(Buffer.from(original.signature),Buffer.from(grant.signature));
}

export function registerRecordings(app: Express, pool: Pool,
  current: (request: Request, principal: Principal, db?: PoolClient) => Promise<boolean>) {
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
        c.invalidated_at,r.quantity,r.official_event,
        f.id AS conflict_id,f.version AS conflict_version
        FROM count_assignment a JOIN stocktake_item i ON i.id=a.item_id
        JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=i.id
        JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
        LEFT JOIN count_conflict f ON f.tenant_id=r.tenant_id AND f.item_id=r.item_id AND f.resolved_at IS NULL
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND i.id=$3 FOR UPDATE OF c,r,i,a`,scope);
      const row=result.rows[0];
      if (!row?.assignment_active || !row.can_count || !await current(req,p,db)) { res.sendStatus(403); return; }
      if (p.recoveryItem && p.recoveryItem.revision!==row.revision) {res.sendStatus(403);return;}
      const historical=await db.query('SELECT enabled FROM receipt_reader WHERE tenant_id=$1 AND actor=$2 AND item_id=$3 FOR SHARE',scope);
      if(!row.stocktake_open && !historical.rows[0]?.enabled){res.sendStatus(403);return;}
      const existing=await db.query(`SELECT fingerprint,outcome FROM command_outcome
        WHERE tenant_id=$1 AND actor=$2 AND operation_id=$3 AND available_until>clock_timestamp()`,[p.tenantId,p.userId,operationId]);
      const command=classify(existing.rows[0],fingerprint,grant.issued,Date.now());
      if(command.kind==='mismatch') { res.status(409).json({ disposition:'payload-mismatch' }); return; }
      if(command.kind==='replay') { res.json(command.outcome); return; }
      if(command.kind==='expired') { res.status(410).json({ disposition:'expired',operationId }); return; }
      if (!row.stocktake_open || row.invalidated_at && grant.issued<=row.invalidated_at.getTime()) {
        const outcome={ disposition:'closed',operationId };
        await db.query('INSERT INTO command_outcome VALUES($1,$2,$3,$4,$5,$6,$7)',
          [p.tenantId,p.userId,operationId,itemId,fingerprint,outcome,availableUntil(grant.issued)]);
        if(!await current(req,p,db)){res.sendStatus(403);return;}
        await db.query('COMMIT'); res.status(409).json(outcome); return;
      }
      if (baseRevision>row.revision || baseRevision<row.revision && !row.official_event) {
        res.status(409).json({ disposition:'stale-revision',operationId }); return;
      }
      const quantity=Number(loose)+(mode==='cartons'?Number(cartons)*row.frozen_pack_size:0);
      if (!Number.isSafeInteger(quantity) || quantity>2147483647) { res.sendStatus(422); return; }
      // Hosted (owner decision, December 5, 2026, third): a quantity that differs from the expected one needs a reason.
      if (hostedPolicy.enabled && quantity!==row.expected_quantity && !explained(reason)) {
        res.status(422).json({ disposition:'reason-required',operationId }); return;
      }
      const observation={itemId,baseRevision,mode,cartons,loose,reason,quantity};
      const inserted=await db.query(`INSERT INTO record_event(tenant_id,actor,operation_id,item_id,observation,recorded_at)
        VALUES($1,$2,$3,$4,$5,clock_timestamp()) RETURNING id`,[p.tenantId,p.userId,operationId,itemId,observation]);
      const eventId=inserted.rows[0].id;
      let conflict: {id:string;version:number}|null=null;
      if(row.conflict_id || baseRevision<row.revision) {
        const changed=row.conflict_id
          ? await db.query('UPDATE count_conflict SET version=$2 WHERE id=$1 RETURNING id,version',[row.conflict_id,row.revision+1])
          : await db.query('INSERT INTO count_conflict(tenant_id,item_id,version) VALUES($1,$2,$3) RETURNING id,version',
              [p.tenantId,itemId,row.revision+1]);
        const reference: {id:string;version:number}=changed.rows[0];
        await db.query('INSERT INTO conflict_observation VALUES($1,$2),($1,$3) ON CONFLICT DO NOTHING',
          [reference.id,row.official_event,eventId]);
        conflict=reference;
      }
      const official=conflict ? row.quantity : quantity;
      await db.query(`UPDATE shared_row SET quantity=$3,version_offset=version_offset+1,
        official_event=$4 WHERE tenant_id=$1 AND item_id=$2`,
        [p.tenantId,itemId,official,conflict?row.official_event:eventId]);
      const changed=await db.query('UPDATE shared_count SET cursor=cursor+1 WHERE tenant_id=$1 AND count_id=$2 RETURNING cursor',[p.tenantId,row.count_id]);
      const cursor=changed.rows[0].cursor;
      const state={itemId,revision:row.revision+1,quantity:official,...(conflict?{conflict}:{})};
      const outcome={operationId,disposition:conflict?'contested':'recorded',...state,cursor,variance:quantity-row.expected_quantity};
      await db.query('INSERT INTO count_change VALUES($1,$2,$3,$4,$5)',[p.tenantId,row.count_id,cursor,itemId,state]);
      await db.query('INSERT INTO command_outcome VALUES($1,$2,$3,$4,$5,$6,$7)',
        [p.tenantId,p.userId,operationId,itemId,fingerprint,outcome,availableUntil(grant.issued)]);
      if (!await current(req,p,db)) { res.sendStatus(403); return; }
      await db.query('COMMIT');
      res.json(outcome);
    } finally { try { await db.query('ROLLBACK'); } finally { db.release(); } }
  });
  app.get('/api/operations/:operationId',async(req,res)=>{
    const p: Principal=res.locals.principal;
    const db=await pool.connect();
    try {
    await db.query('BEGIN');
    // Counters read receipts for their assigned row. A delegated reviewer reads its own
    // resolution receipts while the tenant-and-count delegation is current.
    const {rows}=await db.query(`SELECT o.outcome FROM command_outcome o
      JOIN shared_row r ON r.tenant_id=o.tenant_id AND r.item_id=o.item_id
      JOIN scoped_stocktake_item i ON i.tenant_id=o.tenant_id AND i.id=o.item_id
      WHERE o.tenant_id=$1 AND o.actor=$2 AND o.operation_id=$3 AND available_until>clock_timestamp()
      AND ($4::text IS NULL OR (o.item_id=$4 AND i.revision=$5))
      AND (EXISTS (SELECT 1 FROM count_assignment a JOIN receipt_reader h
            ON h.tenant_id=a.tenant_id AND h.actor=a.user_id AND h.item_id=a.item_id
            WHERE a.tenant_id=o.tenant_id AND a.user_id=o.actor AND a.item_id=o.item_id AND a.assignment_active AND h.enabled)
        OR (o.outcome ? 'conflictId' AND EXISTS (SELECT 1 FROM conflict_resolver d
            WHERE d.tenant_id=o.tenant_id AND d.count_id=r.count_id AND d.actor=o.actor AND d.enabled)))
      FOR SHARE OF o`,
      [p.tenantId,p.userId,req.params.operationId,p.recoveryItem?.id??null,p.recoveryItem?.revision??null]);
    if(!await current(req,p,db)){res.sendStatus(403);return;}
    if(!rows.length){res.status(404).json({disposition:'unknown'});return;}
    res.json(rows[0].outcome);
    } finally {try{await db.query('ROLLBACK');}finally{db.release();}}
  });
  // A conflict is identified by tenant and id. Who may read or resolve it is checked separately.
  const conflictScope = `FROM count_conflict f JOIN shared_row r
    ON r.tenant_id=f.tenant_id AND r.item_id=f.item_id
    JOIN shared_count c ON c.tenant_id=r.tenant_id AND c.count_id=r.count_id
    JOIN stocktake_item i ON i.id=r.item_id
    WHERE f.tenant_id=$1 AND f.id=$2`;
  const conflictFields = `f.id,f.item_id,f.version,f.resolved_at,r.count_id,r.quantity,c.invalidated_at,
    i.revision+r.version_offset AS revision,c.is_open AND i.stocktake_open AS open`;
  // Earlier decisions on the same row stay readable alongside the current version.
  const decisions = `SELECT f.version,f.selected_event AS selected,f.resolved_at AS "resolvedAt",
    (e.observation->>'quantity')::integer AS quantity
    FROM count_conflict f JOIN record_event e ON e.id=f.selected_event
    WHERE f.tenant_id=$1 AND f.item_id=$2 AND f.resolved_at IS NOT NULL ORDER BY f.resolved_at,f.version`;
  const observations = `SELECT e.id,e.actor,e.observation,e.recorded_at AS "recordedAt"
    FROM conflict_observation m JOIN record_event e ON e.id=m.event_id
    WHERE m.conflict_id=$1 ORDER BY e.id`;
  const inScope = (p:Principal,row:{item_id:string;revision:number}) =>
    !p.recoveryItem || p.recoveryItem.id===row.item_id && p.recoveryItem.revision===row.revision;
  // The delegated capability is scoped to tenant and count, independent of item assignment.
  const resolverGrant = `SELECT enabled FROM conflict_resolver WHERE tenant_id=$1 AND count_id=$2 AND actor=$3 FOR SHARE`;
  const assigned = `SELECT 1 FROM count_assignment WHERE tenant_id=$1 AND item_id=$2 AND user_id=$3
    AND assignment_active AND can_count FOR SHARE`;
  app.get('/api/conflicts/:id',async(req,res)=>{
    const p:Principal=res.locals.principal;
    if (!uuid.test(req.params.id)) {res.sendStatus(404);return;}
    const db=await pool.connect();
    try {
      await db.query('BEGIN ISOLATION LEVEL REPEATABLE READ');
      const {rows:[row]}=await db.query(`SELECT ${conflictFields} ${conflictScope}`,[p.tenantId,req.params.id]);
      if(!row?.open || !inScope(p,row)){res.sendStatus(404);return;}
      const {rows:[delegation]}=await db.query(resolverGrant,[p.tenantId,row.count_id,p.userId]);
      const counter=(await db.query(assigned,[p.tenantId,row.item_id,p.userId])).rowCount;
      if(!counter && !delegation?.enabled){res.sendStatus(404);return;}
      const members=(await db.query(observations,[row.id])).rows;
      const history=(await db.query(decisions,[p.tenantId,row.item_id])).rows;
      const canResolve=Boolean(delegation?.enabled && !row.resolved_at && !members.some(member=>member.actor===p.userId));
      // A resolver receives a grant bound to this row; it is verified again at commit.
      const grant=canResolve ? await commandGrant(pool,grantPrincipal(p),row.item_id) : undefined;
      if(!await current(req,p,db)){res.sendStatus(404);return;}
      res.json({id:row.id,version:row.version,itemId:row.item_id,revision:row.revision,quantity:row.quantity,
        resolved:Boolean(row.resolved_at),observations:members,decisions:history,canResolve,...(grant?{grant}:{})});
    } finally {try{await db.query('ROLLBACK');}finally{db.release();}}
  });

  app.post('/api/conflicts/:id/resolve',async(req,res)=>{
    const p:Principal=res.locals.principal;
    const id=req.params.id;
    const {operationId,grant,version,selected}=req.body??{};
    if(!uuid.test(id) || !Number.isSafeInteger(version) || version<1 ||
        typeof selected!=='string' || !/^[1-9]\d{0,18}$/.test(selected) || BigInt(selected)>9223372036854775807n) {
      res.sendStatus(400);return;
    }
    const db=await pool.connect();
    try {
      await db.query('BEGIN');
      // Same lock order as recording and closure: the count first.
      await db.query(`SELECT c.count_id ${conflictScope} FOR UPDATE OF c`,[p.tenantId,id]);
      const {rows:[row]}=await db.query(`SELECT ${conflictFields} ${conflictScope} FOR UPDATE OF f,r,c,i`,[p.tenantId,id]);
      if(!row || !inScope(p,row) || !await current(req,p,db) ||
          !await verifyGrant(pool,p,row.item_id,operationId,grant)){res.sendStatus(403);return;}
      const fingerprint=digest(JSON.stringify(['resolve',id,version,selected,grant.issued,grant.signature]));
      const operationScope=[p.tenantId,p.userId,operationId];
      const {rows:[access]}=await db.query(resolverGrant,[p.tenantId,row.count_id,p.userId]);
      if(!access?.enabled){res.sendStatus(403);return;}
      const {rows:[previous]}=await db.query(`SELECT outcome,fingerprint FROM command_outcome
        WHERE tenant_id=$1 AND actor=$2 AND operation_id=$3 AND available_until>clock_timestamp()`,operationScope);
      const command=classify(previous,fingerprint,grant.issued,Date.now());
      if(command.kind==='mismatch'){res.status(409).json({disposition:'payload-mismatch',operationId});return;}
      if(command.kind==='replay'){res.status(previous.outcome.disposition==='resolved'?200:409).json(previous.outcome);return;}
      if(command.kind==='expired'){res.status(410).json({disposition:'expired',operationId});return;}
      // Settled refusals are durable receipts, so a lost reply recovers them by the same ID.
      const settle=async(outcome:Record<string,unknown>,status:number)=>{
        await db.query('INSERT INTO command_outcome VALUES($1,$2,$3,$4,$5,$6,$7)',
          [...operationScope,row.item_id,fingerprint,outcome,availableUntil(grant.issued)]);
        if(!await current(req,p,db)){res.sendStatus(403);return;}
        await db.query('COMMIT');
        res.status(status).json(outcome);
      };
      // Participants and selections outside the conflict are refused before any receipt is written.
      const members=(await db.query(observations,[id])).rows;
      if(members.some(member=>member.actor===p.userId)){res.sendStatus(403);return;}
      const winner=members.find(member=>member.id===selected);
      if(!winner){res.sendStatus(422);return;}
      // The H3-01 closure fence applies to resolutions too.
      if(!row.open || row.invalidated_at && grant.issued<=row.invalidated_at.getTime()){
        await settle({disposition:'closed',operationId,conflictId:id,version},409);return;
      }
      if(row.resolved_at || row.version!==version){
        await settle({disposition:'stale-conflict',operationId,conflictId:id,version},409);return;
      }
      const quantity=winner.observation.quantity;
      await db.query(`UPDATE count_conflict SET selected_event=$2,resolved_by=$3,resolved_at=clock_timestamp()
        WHERE id=$1`,[id,selected,p.userId]);
      await db.query(`UPDATE shared_row SET quantity=$3,official_event=$4,version_offset=version_offset+1
        WHERE tenant_id=$1 AND item_id=$2`,[p.tenantId,row.item_id,quantity,selected]);
      const {rows:[head]}=await db.query(`UPDATE shared_count SET cursor=cursor+1
        WHERE tenant_id=$1 AND count_id=$2 RETURNING cursor`,[p.tenantId,row.count_id]);
      const state={itemId:row.item_id,revision:row.revision+1,quantity,conflict:null};
      const outcome={...state,cursor:head.cursor,operationId,disposition:'resolved',conflictId:id,version,selected};
      await db.query('INSERT INTO count_change VALUES($1,$2,$3,$4,$5)',[p.tenantId,row.count_id,head.cursor,row.item_id,state]);
      await settle(outcome,200);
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
      const rows=snapshot ? (await db.query(`SELECT s.id AS "itemId",s.revision,s.official_quantity AS quantity,
        CASE WHEN f.id IS NOT NULL THEN jsonb_build_object('id',f.id,'version',f.version) END AS conflict
        FROM scoped_stocktake_item s LEFT JOIN count_conflict f
        ON f.tenant_id=s.tenant_id AND f.item_id=s.id AND f.resolved_at IS NULL
        WHERE s.tenant_id=$1 AND s.id IN (${visible}) ORDER BY s.id`,args)).rows :
        (await db.query(`SELECT cursor,state FROM count_change WHERE tenant_id=$1 AND count_id=$3 AND cursor>$6
          AND item_id IN (${visible}) ORDER BY cursor`,[...args,after])).rows;
      if(!await current(req,p,db)){res.sendStatus(403);return;}
      res.json({snapshot,after,cursor,visibility,rows});
    } finally {try{await db.query('ROLLBACK');}finally{db.release();}}
  });
}
