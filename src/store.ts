import { create } from 'zustand';
import { setField, undoMessage, type Edit, type Issue, type Status } from './core';
import { db, loadAll, loadSome, saveEdits, saveReset, saveUndo } from './db';

/**
 * Memory of one tab. The screen reads only from here.
 * Every way to change an issue (keys, mouse, the test button) ends in `edit`, `undoLast` or `reset`.
 */

export interface Toast {
  id: number;
  text: string;
  canUndo: boolean;
}

interface State {
  ready: boolean;
  /** storage is blocked or broken: nothing can be loaded */
  broken: string | null;
  issues: Issue[];
  selected: ReadonlySet<string>;
  cursor: number;
  toast: Toast | null;
  /** edits that could not be saved, kept for Retry */
  unsaved: Edit[] | null;
  panel: 'none' | 'status' | 'help';
  /** the issue whose title is being typed */
  renaming: { id: string; value: string } | null;
}

export const useStore = create<State>()(() => ({
  ready: false,
  broken: null,
  issues: [],
  selected: new Set<string>(),
  cursor: 0,
  toast: null,
  unsaved: null,
  panel: 'none',
  renaming: null,
}));

const { setState: set, getState: get } = useStore;

/** The letter comes from the address, the rest is random and survives a refresh. */
export const letter = (new URLSearchParams(location.search).get('name') ?? '').replace(/[^A-Z]/g, '').slice(0, 1) || 'C';
const tab = `${letter}-${tabSuffix()}`;

function tabSuffix(): string {
  const key = `two-tab-undo ${letter}`;
  try {
    const old = sessionStorage.getItem(key);
    if (old) return old;
    const made = Math.random().toString(36).slice(2, 10);
    sessionStorage.setItem(key, made);
    return made;
  } catch {
    return Math.random().toString(36).slice(2, 10);
  }
}

const CLEAN = { selected: new Set<string>(), cursor: 0, toast: null, unsaved: null, panel: 'none', renaming: null } as const;

type News = { kind: 'changed'; ids: string[] } | { kind: 'reset' };
const channel = new BroadcastChannel('two-tab-undo');
const tell = (news: News): void => channel.postMessage(news);

/** Takes rows into memory unless memory already holds something newer. */
function take(rows: readonly Issue[]): void {
  const fresh = new Map(rows.map((r) => [r.id, r]));
  set((s) => ({
    issues: s.issues.map((i) => {
      const f = fresh.get(i.id);
      return f && f.rev >= i.rev ? f : i;
    }),
  }));
}

channel.onmessage = (e: MessageEvent<News>): void => {
  const news = e.data;
  if (news.kind === 'changed') {
    void loadSome(news.ids).then(take, () => undefined);
    return;
  }
  void loadAll().then((issues) => {
    clearTimeout(toastTimer);
    set({ issues, ...CLEAN });
  }, () => undefined);
};

export async function start(): Promise<void> {
  try {
    await db.open();
    set({ issues: await loadAll(), ready: true });
  } catch (e) {
    set({ broken: e instanceof Error ? e.message : String(e), ready: true });
  }
}

let toastId = 0;
let toastTimer: ReturnType<typeof setTimeout> | undefined;
export function say(text: string, canUndo = false): void {
  clearTimeout(toastTimer);
  set({ toast: { id: ++toastId, text, canUndo } });
  toastTimer = setTimeout(() => set({ toast: null }), 8000);
}

const describe = (edits: readonly Edit[]): string => {
  const first = edits[0];
  if (!first) return '';
  const what = edits.length === 1 ? first.issueId : `${edits.length} issues`;
  return first.field === 'status' ? `${what} set to ${first.value}.` : `${what} renamed.`;
};

/** Screen first, then storage, then the other tabs. */
export async function edit(edits: Edit[]): Promise<void> {
  const before = get().issues;
  const real = edits.filter((e) => before.find((i) => i.id === e.issueId)?.[e.field] !== e.value);
  if (!real.length) return;
  set({
    issues: before.map((i) =>
      real.filter((e) => e.issueId === i.id).reduce((x, e) => ({ ...setField(x, e.field, e.value, `${tab}:saving`), rev: i.rev }), i),
    ),
  });
  try {
    take(await saveEdits(real, tab));
    set({ unsaved: null });
    tell({ kind: 'changed', ids: real.map((e) => e.issueId) });
    say(describe(real), true);
  } catch {
    clearTimeout(toastTimer);
    set({ unsaved: real, toast: null });
  }
}

let retrying = false;
/** Reads what is stored and tries the lost edits again on top of it. */
export async function retry(): Promise<void> {
  const { unsaved } = get();
  if (!unsaved || retrying) return;
  retrying = true;
  try {
    take(await saveEdits(unsaved, tab));
    set({ unsaved: null });
    tell({ kind: 'changed', ids: unsaved.map((e) => e.issueId) });
    say('Saved.');   // no Undo button here: it would stand where Retry was, and a double click would take the change back
  } catch {
    set({ unsaved: [...unsaved] });
  } finally {
    retrying = false;
  }
}

let emptyUndos = 0;
export async function undoLast(): Promise<void> {
  try {
    const r = await saveUndo(tab);
    if (!r) return say(emptyUndos++ ? "Still nothing. The other tab's work is not yours to undo." : 'Nothing left to undo in this tab.');
    emptyUndos = 0;
    take(r.issues);
    if (r.restored.length) tell({ kind: 'changed', ids: r.restored });
    say(undoMessage(r.restored, r.kept));
  } catch {
    say('Undo could not be saved. Nothing was changed.');
  }
}

export async function reset(): Promise<void> {
  const issues = await saveReset();
  clearTimeout(toastTimer);
  set({ issues, ...CLEAN });
  tell({ kind: 'reset' });
}

export function setStatus(status: Status): Promise<void> {
  const ids = targets();
  set({ panel: 'none' });
  return edit(ids.map((issueId) => ({ issueId, field: 'status', value: status })));
}

/** The selection, or the highlighted row if nothing is selected. */
export function targets(): string[] {
  const { selected, issues, cursor } = get();
  if (selected.size) return issues.filter((i) => selected.has(i.id)).map((i) => i.id);
  const one = issues[cursor];
  return one ? [one.id] : [];
}

export function toggle(id: string): void {
  const { issues, selected } = get();
  const next = new Set(selected);
  if (!next.delete(id)) next.add(id);
  set({ selected: next, cursor: Math.max(0, issues.findIndex((i) => i.id === id)), toast: null });
}

export const clearSelection = (): void => set({ selected: new Set() });
export const openPanel = (panel: State['panel']): void => set({ panel });
export const setCursor = (cursor: number): void => set({ cursor });

export function startRename(id?: string): void {
  const { issues, cursor } = get();
  const issue = id ? issues.find((i) => i.id === id) : issues[cursor];
  if (issue) set({ renaming: { id: issue.id, value: issue.title }, panel: 'none', cursor: issues.indexOf(issue) });
}
export function typeTitle(value: string): void {
  const { renaming } = get();
  if (renaming) set({ renaming: { ...renaming, value } });
}
/** An empty title is refused and the field stays open; `leave` closes it in any case. */
export async function finishRename(leave = false): Promise<void> {
  const { renaming } = get();
  if (!renaming) return;
  const value = renaming.value.trim();
  if (!value && !leave) return say('An issue needs a title.');
  set({ renaming: null });
  if (value) await edit([{ issueId: renaming.id, field: 'title', value }]);
}
export const cancelRename = (): void => set({ renaming: null });

export function move(by: 1 | -1, extend = false): void {
  const { cursor, issues, selected } = get();
  const to = Math.min(issues.length - 1, Math.max(0, cursor + by));
  const [from, next] = [issues[cursor], issues[to]];
  if (!from || !next) return;
  set({ cursor: to, selected: extend ? new Set([...selected, from.id, next.id]) : selected });
}
