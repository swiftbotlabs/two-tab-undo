import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { applyEdits, nextToUndo, STATUSES, undo, undoMessage, type Command, type Issue } from '../src/core';
import { checkRandomHistories, differs, History, replay, type Step } from '../src/random';
import { NEW_TITLE, SAMPLE } from '../src/sample';

const all = SAMPLE.map((i) => i.id);
const status = (ids: string[], value: string) => ids.map((issueId) => ({ issueId, field: 'status' as const, value }));
const title = (issueId: string, value: string) => [{ issueId, field: 'title' as const, value }];
const get = (h: History, id: string): Issue => {
  const i = h.issues.get(id);
  if (!i) throw new Error(id);
  return i;
};

const played = (): History => {
  const h = new History();
  h.run({ tab: 'A', edits: status(all, 'Done') });
  h.run({ tab: 'B', edits: title('ENG-41', NEW_TITLE) });
  h.run({ tab: 'B', edits: status(['ENG-42'], 'In Review') });
  return h;
};

describe('the test from the plan', () => {
  it('takes back only the changes of tab A', () => {
    const h = played();
    h.run({ tab: 'A', undo: true });
    expect([...h.issues.values()].map((i) => [i.id, i.status, i.title])).toEqual([
      ['ENG-40', 'Todo', SAMPLE[0]?.title],
      ['ENG-41', 'Todo', NEW_TITLE],
      ['ENG-42', 'In Review', SAMPLE[2]?.title],
    ]);
  });

  it('says what it left alone', () => {
    const h = played();
    const target = nextToUndo(h.log, 'A') as Command;
    const r = undo(target, [...h.issues.values()], h.log);
    expect(undoMessage(r.restored, r.kept)).toBe('2 of 3 restored. ENG-42 was changed in another tab.');
  });

  it('does not bring the undone value back when tab B undoes later', () => {
    const h = played();
    h.run({ tab: 'A', undo: true });
    h.run({ tab: 'B', undo: true });
    expect(get(h, 'ENG-42').status).toBe('Todo');
    h.run({ tab: 'B', undo: true });
    expect([...h.issues.values()].map(({ title, status, stamps }) => ({ title, status, stamps }))).toEqual(SAMPLE.map(({ title, status, stamps }) => ({ title, status, stamps })));
  });
});

const step: fc.Arbitrary<Step> = fc.oneof(
  { weight: 2, arbitrary: fc.record({ tab: fc.constantFrom('A', 'B', 'C'), undo: fc.constant(true as const) }) },
  { weight: 3, arbitrary: fc.record({ tab: fc.constantFrom('A', 'B', 'C'), edits: fc.uniqueArray(fc.constantFrom(...all), { minLength: 1 }).chain((ids) => fc.constantFrom(...STATUSES).map((s) => status(ids, s))) }) },
  { weight: 1, arbitrary: fc.record({ tab: fc.constantFrom('A', 'B', 'C'), edits: fc.tuple(fc.constantFrom(...all), fc.constantFrom('one', 'two', 'three')).map(([id, t]) => title(id, t)) }) },
);

describe('any order of edits and undos from three tabs', () => {
  it('looks as if the undone edits never happened, after every step', async () => {
    await fc.assert(fc.property(fc.array(step, { maxLength: 40 }), (steps) => {
      const h = new History();
      return steps.every((s) => { h.run(s); return h.ok(); });
    }), { numRuns: 3000 });
  });

  it('ends at the sample issues when every tab undoes everything', async () => {
    await fc.assert(fc.property(fc.array(step, { maxLength: 30 }), fc.array(fc.constantFrom('A', 'B', 'C'), { maxLength: 30 }), (steps, order) => {
      const h = new History();
      for (const s of steps) h.run(s);
      for (const tab of order) h.run({ tab, undo: true });
      for (const tab of ['A', 'B', 'C']) while (h.log.some((c) => c.tab === tab && !c.undone)) h.run({ tab, undo: true });
      return [...h.issues.values()].every((i) => { const s = SAMPLE.find((x) => x.id === i.id); return s?.title === i.title && s.status === i.status && !i.stamps.title && !i.stamps.status; });
    }), { numRuns: 1000 });
  });

  it('would catch the rule of our first plan, which does not re-point the covering command', async () => {
    const naive = (steps: Step[]): boolean => {
      let issues = [...SAMPLE];
      let log: Command[] = [];
      const put = (rows: Issue[]) => { issues = issues.map((i) => rows.find((r) => r.id === i.id) ?? i); };
      for (const s of steps) {
        if ('undo' in s) {
          const target = nextToUndo(log, s.tab);
          if (!target) continue;
          put(undo(target, issues, []).issues);   // no other commands are passed in, so none is re-pointed
          log = log.map((c) => (c.id === target.id ? { ...c, undone: true } : c));
        } else {
          const r = applyEdits(issues, s.edits, { id: `c${log.length + 1}`, tab: s.tab, at: 0 });
          if (r) { put(r.issues); log.push(r.command); }
        }
        if (differs(issues, replay(SAMPLE, log))) return false;
      }
      return true;
    };
    await expect((async () => { await fc.assert(fc.property(fc.array(step, { maxLength: 40 }), naive), { numRuns: 3000 }); })()).rejects.toThrow(/Counterexample/);
  });
});

describe('edges', () => {
  it('records nothing when an edit changes nothing', () => {
    expect(applyEdits(SAMPLE, status(all, 'Todo'), { id: 'x', tab: 'A', at: 0 })).toBeNull();
    expect(applyEdits(SAMPLE, status(['ENG-99'], 'Done'), { id: 'x', tab: 'A', at: 0 })).toBeNull();
  });

  it('has a sentence for every outcome', () => {
    expect(undoMessage(['ENG-40'], [])).toBe('ENG-40 restored.');
    expect(undoMessage(all, [])).toBe('3 of 3 restored.');
    expect(undoMessage([], ['ENG-42'])).toBe('Nothing to take back: ENG-42 was changed in another tab.');
    expect(undoMessage(['ENG-40'], ['ENG-41', 'ENG-42'])).toBe('1 of 3 restored. ENG-41 and ENG-42 were changed in another tab.');
  });

  it('the check on the page finds nothing wrong and can be repeated', () => {
    const r = checkRandomHistories(2000, 7);
    expect(r.wrong).toBe(0);
    expect(r).toEqual(checkRandomHistories(2000, 7));
    expect(r.undos).toBeGreaterThan(5000);
  });
});
