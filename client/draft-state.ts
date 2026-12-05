// The single owner of what is known about the input on screen (D-02). Every rule that decides
// whether input is unsaved or stale, or which revision it belongs to, is a transition here.

export type InputState = {
  // Increases on every input change and replacement; never reset. An asynchronous operation may
  // acknowledge or replace visible input only if the epoch it started with is still current.
  epoch: number;
  // The official revision the visible input belongs to.
  revision: number;
  // Typed since the last load.
  edited: boolean;
  // A confirmed, reopenable local save covers the visible input.
  saved: boolean;
  // Typing has started and its revision is already fixed.
  dirty: boolean;
};
export type RowFacts = { itemRevision: number; headRevision: number | undefined; hasInput: boolean };
type Values = { mode: string; cartons: string; loose: string; reason?: string | null };
// A reason is compared as sent: trimmed, and blank means none.
export const sentReason = (reason: string | null | undefined) => reason?.trim() || null;

export function initialInput(itemRevision: number, hasHead: boolean): InputState {
  return { epoch: 0, revision: itemRevision, edited: false, saved: hasHead, dirty: false };
}

export const isUnsaved = (state: InputState) => state.edited && !state.saved;

export const isStaleHead = ({ headRevision, itemRevision }: RowFacts) =>
  headRevision !== undefined && headRevision < itemRevision;

export function isStaleInput(state: InputState, facts: RowFacts) {
  return !isStaleHead(facts) && facts.hasInput && state.revision < facts.itemRevision &&
    (isUnsaved(state) || facts.headRevision === undefined);
}

export const saveBase = (state: InputState, facts: RowFacts) =>
  isStaleInput(state, facts) ? state.revision : facts.itemRevision;

// Editing input that is already stale keeps its revision: only an explicit Continue moves it on.
export function edited(state: InputState, facts: RowFacts): InputState {
  const keep = state.dirty || isStaleInput(state, facts);
  return { epoch: state.epoch + 1, revision: keep ? state.revision : facts.itemRevision,
    edited: true, saved: false, dirty: true };
}

// A stored or empty draft replaced the visible input. It belongs to the revision it was saved at.
export function shown(state: InputState, revision: number, savedOnDevice: boolean): InputState {
  return { epoch: state.epoch + 1, revision, edited: false, saved: savedOnDevice, dirty: false };
}

// A write is in progress, or newer input was kept: nothing confirms what is on screen.
export const unconfirmed = (state: InputState): InputState => ({ ...state, saved: false });

// A completed local write acknowledges only the exact input it started from.
export function acknowledged(state: InputState, epoch: number, revision: number, reachable: boolean): InputState {
  if (epoch !== state.epoch) return state;
  return { ...state, revision, saved: reachable, dirty: false };
}

// The only change since this input was viewed is the user's own confirmed recording. Visible
// input that differs from the command, including its reason, was not recorded, so it keeps its revision.
export function recordingConfirmed(state: InputState, visible: Values,
  command: Values & { baseRevision: number }, revision: number): InputState {
  const recorded = visible.mode === command.mode && visible.loose === command.loose &&
    (visible.mode === 'units' || visible.cartons === command.cartons) &&
    sentReason(visible.reason) === sentReason(command.reason);
  return recorded && state.revision === command.baseRevision ? { ...state, revision } : state;
}
