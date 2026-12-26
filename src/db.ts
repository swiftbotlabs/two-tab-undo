import Dexie, { type EntityTable, type Table } from 'dexie';
import { applyEdits, undo, type Command, type Edit, type Issue } from './core';
import { SAMPLE } from './sample';

class Store extends Dexie {
  issues!: EntityTable<Issue, 'id'>;
  commands!: Table<Command, number>;
  constructor() {
    super('two-tab-undo');
    this.version(1).stores({ issues: 'id, sort', commands: '++seq, &id, tab, *issueIds' });
    this.on('populate', () => void this.issues.bulkAdd([...SAMPLE]));
  }
}

export const db = new Store();

export const loadAll = (): Promise<Issue[]> => db.issues.orderBy('sort').toArray();
export const loadSome = async (ids: string[]): Promise<Issue[]> => (await db.issues.bulkGet(ids)).filter((i) => i !== undefined);

/**
 * Tells the other tabs which issues to read again. Every save calls it as its last step inside the transaction.
 * Their read waits in the database until this transaction has ended, so they get what was really stored.
 * After the commit would be too late: a tab that dies in between would leave the others with old rows.
 */
export type Tell = (ids: string[]) => void;

/** Issues and command are saved in one transaction: after a crash there are both or neither. */
export function saveEdits(edits: readonly Edit[], tab: string, tell: Tell): Promise<Issue[]> {
  return db.transaction('rw', db.issues, db.commands, async () => {
    const stored = await loadSome([...new Set(edits.map((e) => e.issueId))]);
    const r = applyEdits(stored, edits, { id: `${tab}:${newId()}`, tab, at: Date.now() });
    if (!r) return stored;
    await db.issues.bulkPut(r.issues);
    await db.commands.add(r.command);
    tell(r.command.issueIds);
    return r.issues;
  });
}

export interface Undone {
  issues: Issue[];
  restored: string[];
  kept: string[];
}

/** Takes back the newest edit of this tab. null = nothing left to undo. */
export function saveUndo(tab: string, tell: Tell): Promise<Undone | null> {
  return db.transaction('rw', db.issues, db.commands, async () => {
    const target = (await db.commands.where('tab').equals(tab).sortBy('seq')).findLast((c) => c.kind === 'edit' && !c.undone);
    if (!target) return null;
    const live = await db.commands.where('issueIds').anyOf(target.issueIds).distinct().filter((c) => !c.undone && c.kind === 'edit').toArray();
    const r = undo(target, await loadSome(target.issueIds), live);
    await db.issues.bulkPut(r.issues);
    await db.commands.bulkPut(r.commands);
    await db.commands.add({ id: `${tab}:${newId()}`, tab, at: Date.now(), kind: 'undo', issueIds: target.issueIds, changes: [], undone: false, undoes: target.id });
    if (r.restored.length) tell(r.restored);
    return { issues: r.issues, restored: r.restored, kept: r.kept };
  });
}

/** Back to the three sample issues. Revisions keep rising, so every open tab takes the reset. */
export function saveReset(tell: () => void): Promise<Issue[]> {
  return db.transaction('rw', db.issues, db.commands, async () => {
    const rev = Math.max(0, ...(await db.issues.toArray()).map((i) => i.rev)) + 1;
    const fresh = SAMPLE.map((i) => ({ ...i, rev }));
    await db.commands.clear();
    await db.issues.clear();
    await db.issues.bulkPut(fresh);
    tell();
    return fresh;
  });
}

/** randomUUID exists only on https and localhost */
const newId = (): string => globalThis.crypto.randomUUID?.() ?? Math.random().toString(36).slice(2);
