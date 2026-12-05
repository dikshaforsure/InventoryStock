// The single owner of the count sheet's navigation context (I8): filter, sort and the row anchor that
// Back returns to. It is private to this device and scope, and restoring it only reads: no server
// write and no change to official data. A context written by a newer version is left untouched.
export const filterNames = ['all', 'uncounted', 'discrepancies', 'conflicts'] as const;
export const sortNames = ['shelf', 'item', 'variance'] as const;
export type Filter = typeof filterNames[number];
export type Sort = typeof sortNames[number];
export type SheetContext = { schemaVersion: 1; countId: string; filter: Filter; sort: Sort; anchor: string | null };
export type Decoded = { context: SheetContext | null; writable: boolean };

export const contextKey = (scope: string, countId: string) => 'spectov-h4-sheet:' + JSON.stringify([scope, countId]);
export const defaults = (countId: string): SheetContext => ({ schemaVersion: 1, countId, filter: 'all', sort: 'shelf', anchor: null });

export function decodeContext(raw: string | null, countId: string): Decoded {
  if (raw === null) return { context: null, writable: true };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { return { context: null, writable: true }; }
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return { context: null, writable: true };
  const { schemaVersion, countId: stored, filter, sort, anchor } = value as Record<string, unknown>;
  // Another version's context is preserved: read nothing from it and never overwrite it.
  if (schemaVersion !== 1) return { context: null, writable: typeof schemaVersion !== 'number' };
  const valid = stored === countId && filterNames.includes(filter as Filter) && sortNames.includes(sort as Sort) &&
    (anchor === null || typeof anchor === 'string' && anchor.length <= 128);
  return valid ? { context: { schemaVersion: 1, countId, filter: filter as Filter, sort: sort as Sort, anchor: anchor as string | null },
    writable: true } : { context: null, writable: true };
}

export const encodeContext = (context: SheetContext) => JSON.stringify(context);
