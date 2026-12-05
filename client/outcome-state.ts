// The single owner of how a stored command outcome may change. Late or older information never
// weakens what is already known, and a command known to be unsendable is never dispatched again.

export type CommandKind = 'record' | 'resolution';

// Settled commands neither block a new command nor offer a resend.
// A stale-revision refusal is not settled: the queued command keeps its original base and stays sendable.
const settled: Record<CommandKind, readonly string[]> = {
  record: ['recorded', 'contested', 'closed'],
  resolution: ['resolved', 'stale-conflict', 'payload-mismatch', 'closed'],
};
// The server refused these without executing them, so a fresh grant may try the choice again.
const replaceable = ['closed', 'expired-unconfirmed'];
// Refusals under which sending the same command again cannot change anything.
const unsendable: Record<CommandKind, readonly string[]> = {
  record: ['closed', 'expired-unconfirmed'],
  resolution: ['closed', 'expired-unconfirmed', 'stale-conflict', 'payload-mismatch'],
};

export const isSettled = (kind: CommandKind, disposition: string) => settled[kind].includes(disposition);
// H5-02 (D-06, approved slice plan, slice 2): a new Record Count waits for every recording whose outcome may still
// change. A known expiry no longer can: the server's 410 came after its own receipt lookup, and an expired
// command never executes. The expired entry stays kept, labelled and unsendable; a fresh, explicit
// recording is a new command under a new operation ID against the current revision.
export const blocksNewRecord = (disposition: string) => !isSettled('record', disposition) && disposition !== 'expired-unconfirmed';
export const isReplaceableResolution = (disposition: string) => replaceable.includes(disposition);
export const maySend = (kind: CommandKind, disposition: string) =>
  !unsendable[kind].includes(disposition) && !disposition.startsWith('expired');

export function mergeOutcome(kind: CommandKind, known: string, next: string) {
  if (isSettled(kind, known)) return known;
  if (known === 'expired-unconfirmed' && next === 'unknown') return known;
  return next;
}

const noun: Record<CommandKind, string> = { record: 'recording', resolution: 'resolution' };

export function describeKnown(kind: CommandKind, known: string) {
  return known === 'expired-unconfirmed' ? `The ${noun[kind]} is known to be expired and unconfirmed.`
    : `The ${noun[kind]} outcome is already known: ${known}.`;
}

export const absentReceipt = (kind: CommandKind, known: string) => 'No receipt was found. ' +
  (isSettled(kind, known) || known === 'expired-unconfirmed' ? describeKnown(kind, known)
    : `The ${noun[kind]} outcome is still unknown.`);

export const refusedSend = (kind: CommandKind, known: string) =>
  `Not sent. ${describeKnown(kind, known)} Check its outcome.`;
