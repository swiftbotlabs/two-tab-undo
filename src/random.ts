import { applyEdits, nextToUndo, STATUSES, undo, type Command, type Edit, type Field, type Issue } from './core';
import { SAMPLE } from './sample';

/** What a list of commands must lead to: for every field, the value of its last command that is not undone. */
export function replay(start: readonly Issue[], log: readonly Command[]): Map<string, string> {
  const want = new Map<string, string>();
  for (const i of start) want.set(`${i.id} title`, i.title).set(`${i.id} status`, i.status);
  for (const c of log) if (c.kind === 'edit' && !c.undone) for (const x of c.changes) want.set(`${x.issueId} ${x.field}`, x.value);
  return want;
}

export function differs(issues: Iterable<Issue>, want: ReadonlyMap<string, string>): boolean {
  for (const i of issues) if (want.get(`${i.id} title`) !== i.title || want.get(`${i.id} status`) !== i.status) return true;
  return false;
}

export type Step = { tab: string; edits: Edit[] } | { tab: string; undo: true };

/** Runs steps through the same functions the page uses, on plain arrays in place of the database. */
export class History {
  issues = new Map(SAMPLE.map((i) => [i.id, i]));
  log: Command[] = [];
  edits = 0;
  undos = 0;

  run(step: Step): void {
    if ('undo' in step) {
      const target = nextToUndo(this.log, step.tab);
      if (!target) return;
      const r = undo(target, [...this.issues.values()], this.log.filter((c) => !c.undone));
      for (const i of r.issues) this.issues.set(i.id, i);
      for (const c of r.commands) this.log[this.log.findIndex((x) => x.id === c.id)] = c;
      this.undos++;
    } else {
      const r = applyEdits([...this.issues.values()], step.edits, { id: `c${this.log.length + 1}`, tab: step.tab, at: 0 });
      if (!r) return;
      for (const i of r.issues) this.issues.set(i.id, i);
      this.log.push(r.command);
      this.edits++;
    }
  }

  ok(): boolean {
    return !differs(this.issues.values(), replay(SAMPLE, this.log));
  }
}

/** Small seeded generator (mulberry32), so a run can be repeated. */
export function generator(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Report {
  histories: number;
  edits: number;
  undos: number;
  wrong: number;
}

/** Random edits and undos from three tabs. After every single step the issues must equal the replay. */
export function checkRandomHistories(histories: number, seed: number): Report {
  const rnd = generator(seed);
  const pick = <T,>(xs: readonly T[]): T => xs[Math.floor(rnd() * xs.length)] as T;
  const report: Report = { histories, edits: 0, undos: 0, wrong: 0 };
  const ids = SAMPLE.map((i) => i.id);
  for (let h = 0; h < histories; h++) {
    const history = new History();
    let right = true;
    for (let s = 0; s < 20; s++) {
      const tab = pick(['A', 'B', 'C']);
      if (rnd() < 0.4) history.run({ tab, undo: true });
      else {
        const field: Field = pick(['title', 'status']);
        const value = field === 'status' ? pick(STATUSES) : `title ${Math.floor(rnd() * 5)}`;
        history.run({ tab, edits: ids.filter(() => rnd() < 0.6).map((issueId) => ({ issueId, field, value })) });
      }
      right &&= history.ok();
    }
    report.edits += history.edits;
    report.undos += history.undos;
    if (!right) report.wrong++;
  }
  return report;
}
