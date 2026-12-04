// The single owner of checkpoint schema versions (I8). Pure and shared: client/checkpoint.ts and the
// server's checkpoint validation both import it.
//   1  draft operands, focus and parent
//   3  version 1 plus the recording operations it depends on
//   4  version 1 or 3 plus a nonblank variance reason (H4); operations optional
// A draft is written at the lowest version that holds its content, so drafts without a reason keep
// their H3 shape and stay readable by earlier clients. A client that meets a version it does not
// know preserves the bytes and refuses lossy saves (IncompatibleCheckpointError in checkpoint.ts).
export const knownVersions = [1, 3, 4] as const;
export type SchemaVersion = typeof knownVersions[number];
export const maxReason = 512;
const operationId = /^[a-f0-9]{64}\.[a-f0-9-]{36}$/;

export const isKnownVersion = (value: unknown): value is SchemaVersion => knownVersions.includes(value as SchemaVersion);

const hasReason = (reason: unknown): reason is string =>
  typeof reason === 'string' && reason.trim() !== '' && reason.length <= maxReason && !reason.includes('\0');
const validOperations = (operations: unknown) => Array.isArray(operations) && operations.length <= 32 &&
  operations.every(id => typeof id === 'string' && operationId.test(id));

// Version-specific fields only; the shared draft fields are validated by the caller.
export function validVersionFields(value: { schemaVersion?: unknown; operations?: unknown; reason?: unknown }) {
  const { schemaVersion, operations, reason } = value;
  // Version 1 never validated a stray operations field; earlier clients may have stored one, so it stays ignored.
  if (schemaVersion === 1) return reason === undefined;
  if (schemaVersion === 3) return validOperations(operations) && reason === undefined;
  if (schemaVersion === 4) return (operations === undefined || validOperations(operations)) && hasReason(reason);
  return false;
}

// A nonblank reason (kept exactly as typed) needs version 4. Otherwise the writer's H3 version holds:
// 'base' is what the writer chose before H4; leaving version 4 falls back by content.
export function withSchema<T extends { reason?: string; operations?: string[]; schemaVersion?: number }>(
  checkpoint: T, base: SchemaVersion) {
  const { reason, schemaVersion: _previous, ...rest } = checkpoint;
  if (hasReason(reason)) return { ...rest, reason, schemaVersion: 4 as const };
  return { ...rest, schemaVersion: base === 4 ? (rest.operations ? 3 : 1) : base };
}
