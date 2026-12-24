/**
 * The rules of the proof, with no browser in them. One write path: every change is a command.
 *
 * A command keeps, for each field it changed, the value and the stamp that were there before.
 * An issue keeps, for each field, the stamp of the command that last set it.
 * So the commands on one field form a chain: each one points back to the one it covered.
 *
 * Undo takes one command out of that chain:
 *  - it is the newest on the field: the old value and the old stamp go back;
 *  - another command covers it: the field stays, and the covering command is re-pointed to what was there
 *    before the undone one. Without that second step, undoing the covering command later would bring the
 *    undone value back.
 */

export const STATUSES = ['Todo', 'In Progress', 'In Review', 'Done'] as const;
export type Status = (typeof STATUSES)[number];
export type Field = 'title' | 'status';

export interface Issue {
  id: string;
  sort: number;
  title: string;
  status: Status;
  /** field -> id of the command that last set it; '' = never changed */
  stamps: Record<Field, string>;
  /** goes up by one with every write, so a late read can never replace a newer one */
  rev: number;
}

export interface Edit {
  issueId: string;
  field: Field;
  value: string;
}

export interface Change extends Edit {
  before: { value: string; stamp: string };
}

export interface Command {
  /** order in which commands were saved; given by the database */
  seq?: number;
  id: string;
  /** which tab sent it: 'A', 'B', ... then a random part */
  tab: string;
  at: number;
  kind: 'edit' | 'undo';
  issueIds: string[];
  changes: Change[];
  undone: boolean;
  /** for kind 'undo': the command it took back */
  undoes?: string;
}

export interface UndoResult {
  issues: Issue[];
  /** the undone command, now marked, and any covering command that was re-pointed */
  commands: Command[];
  restored: string[];
  kept: string[];
}

export function setField(issue: Issue, field: Field, value: string, stamp: string): Issue {
  const next: Issue = { ...issue, stamps: { ...issue.stamps, [field]: stamp }, rev: issue.rev + 1 };
  if (field === 'status') next.status = value as Status;
  else next.title = value;
  return next;
}

/** Applies edits to the stored issues. Edits that change nothing are left out; null means nothing changed at all. */
export function applyEdits(
  stored: readonly Issue[],
  edits: readonly Edit[],
  meta: { id: string; tab: string; at: number },
): { issues: Issue[]; command: Command } | null {
  const now = new Map(stored.map((i) => [i.id, i]));
  const changes: Change[] = [];
  for (const e of edits) {
    const issue = now.get(e.issueId);
    if (!issue || issue[e.field] === e.value) continue;
    changes.push({ ...e, before: { value: issue[e.field], stamp: issue.stamps[e.field] } });
    now.set(issue.id, setField(issue, e.field, e.value, meta.id));
  }
  if (!changes.length) return null;
  const issueIds = [...new Set(changes.map((c) => c.issueId))];
  return {
    issues: issueIds.flatMap((id) => now.get(id) ?? []),
    command: { ...meta, kind: 'edit', issueIds, changes, undone: false },
  };
}

/** The newest command of this tab that can still be undone. */
export function nextToUndo(commands: readonly Command[], tab: string): Command | undefined {
  return commands.findLast((c) => c.tab === tab && c.kind === 'edit' && !c.undone);
}

/** `live` holds the commands on the same issues that are not undone. */
export function undo(target: Command, stored: readonly Issue[], live: readonly Command[]): UndoResult {
  const now = new Map(stored.map((i) => [i.id, i]));
  const touched = new Map<string, Command>([[target.id, { ...target, undone: true }]]);
  const restored = new Set<string>();
  const kept = new Set<string>();
  for (const change of target.changes) {
    const issue = now.get(change.issueId);
    if (!issue) continue;
    if (issue.stamps[change.field] === target.id) {
      now.set(issue.id, setField(issue, change.field, change.before.value, change.before.stamp));
      restored.add(issue.id);
      continue;
    }
    kept.add(issue.id);
    for (const command of live) {
      const current = touched.get(command.id) ?? command;
      if (current.undone || !current.changes.some((c) => sits(c, change, target.id))) continue;
      touched.set(command.id, {
        ...current,
        changes: current.changes.map((c) => (sits(c, change, target.id) ? { ...c, before: change.before } : c)),
      });
    }
  }
  const issues = [...restored].flatMap((id) => now.get(id) ?? []);
  return {
    issues,
    commands: [...touched.values()],
    restored: [...restored],
    kept: [...kept].filter((id) => !restored.has(id)),
  };
}

/** true if change `c` was made directly on top of `below`, which belongs to command `id` */
const sits = (c: Change, below: Change, id: string): boolean =>
  c.issueId === below.issueId && c.field === below.field && c.before.stamp === id;

export function undoMessage(restored: readonly string[], kept: readonly string[]): string {
  const all = restored.length + kept.length;
  const names = kept.length > 1 ? `${kept.slice(0, -1).join(', ')} and ${kept.at(-1)}` : (kept[0] ?? '');
  const why = `${names} ${kept.length > 1 ? 'were' : 'was'} changed in another tab.`;
  if (!kept.length) return all === 1 ? `${restored[0]} restored.` : `${all} of ${all} restored.`;
  return restored.length ? `${restored.length} of ${all} restored. ${why}` : `Nothing to take back: ${why}`;
}
