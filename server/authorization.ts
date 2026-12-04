// The single owner of who may perform H4 count actions (I6). permits() is pure; countFacts() reads
// the facts inside the caller's transaction so the decision is made again at commit, and the caller
// passes the current session, lease and target check (the existing `current`) as `session`.
import type { PoolClient } from 'pg';

export type CountAction = 'create' | 'assign' | 'read-count' | 'submit' | 'return' | 'approve';
export type Facts = {
  session: boolean;          // same session, live lease and verified target, checked now
  recovery: boolean;         // a recovery principal limited to one verified item
  coordinator: boolean;      // enabled Coordinator in this tenant
  counter: boolean;          // active assignment with counting rights in this count
  reviewer: boolean;         // enabled delegated Reviewer for this count
  recordedInCount: boolean;  // has any recording in this count
};

export function permits(action: CountAction, f: Facts): boolean {
  // A recovery principal is limited to its verified item; count-level commands and reads stay closed.
  if (!f.session || f.recovery) return false;
  switch (action) {
    case 'create': case 'assign': return f.coordinator;
    case 'submit': return f.counter;
    // Decision 4: a delegated Reviewer who recorded nothing in this count.
    case 'return': case 'approve': return f.reviewer && !f.recordedInCount;
    case 'read-count': return f.counter || f.coordinator || f.reviewer;
  }
}

type Principal = { tenantId: string; userId: string; recoveryItem?: unknown };

export async function countFacts(db: PoolClient, p: Principal, countId: string, session: boolean): Promise<Facts> {
  const { rows: [row] } = await db.query(`SELECT
      EXISTS (SELECT 1 FROM count_coordinator WHERE tenant_id=$1 AND actor=$2 AND enabled) AS coordinator,
      EXISTS (SELECT 1 FROM count_assignment a JOIN shared_row r ON r.tenant_id=a.tenant_id AND r.item_id=a.item_id
        WHERE a.tenant_id=$1 AND a.user_id=$2 AND r.count_id=$3 AND a.assignment_active AND a.can_count) AS counter,
      EXISTS (SELECT 1 FROM count_reviewer WHERE tenant_id=$1 AND count_id=$3 AND actor=$2 AND enabled) AS reviewer,
      EXISTS (SELECT 1 FROM record_event e JOIN shared_row r ON r.tenant_id=e.tenant_id AND r.item_id=e.item_id
        WHERE e.tenant_id=$1 AND e.actor=$2 AND r.count_id=$3) AS "recordedInCount"`, [p.tenantId, p.userId, countId]);
  return { session, recovery: Boolean(p.recoveryItem), ...row };
}

export async function authorize(db: PoolClient, p: Principal, action: CountAction, countId: string,
  current: () => Promise<boolean>) {
  return permits(action, await countFacts(db, p, countId, await current()));
}
