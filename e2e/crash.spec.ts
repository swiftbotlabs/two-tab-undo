import { expect, test, type Page } from '@playwright/test';
import type { Command, Issue } from '../src/core';
import { differs, generator, replay } from '../src/random';
import { SAMPLE } from '../src/sample';

/**
 * What a save leaves behind when the tab dies or reloads in the middle of it.
 * Every check reads the database itself and the screen of a second tab that stays open.
 */

interface Disk { issues: Issue[]; log: Command[] }
const disk = (p: Page): Promise<Disk> => p.evaluate(() => new Promise((done, fail) => {
  const open = indexedDB.open('two-tab-undo');
  open.onerror = () => fail(open.error);
  open.onsuccess = () => {
    const db = open.result;
    const t = db.transaction(['issues', 'commands'], 'readonly');
    const issues = t.objectStore('issues').getAll();
    const log = t.objectStore('commands').getAll();
    t.oncomplete = () => { db.close(); done({ issues: issues.result as never, log: log.result as never }); };
  };
}));

/** One line per issue: title, status, and which tab set them. */
const screen = (p: Page) => p.locator('[data-issue]').evaluateAll((els) => els.map((e) =>
  [e.getAttribute('data-issue'), e.querySelector('[data-title]')?.textContent, e.querySelector('[data-status]')?.getAttribute('data-status'), ...[...e.querySelectorAll('p > span')].slice(1).map((s) => s.textContent)].join(' | ')));
const lines = ({ issues }: Disk) => [...issues].sort((x, y) => x.sort - y.sort).map((i) =>
  [i.id, i.title, i.status, ...(['title', 'status'] as const).filter((f) => i.stamps[f]).map((f) => `${f} by tab ${i.stamps[f].slice(0, 1)}`)].join(' | '));

/** Issues and commands on disk tell the same story, and both are shown by this tab. */
async function agrees(p: Page): Promise<Disk> {
  const now = await disk(p);
  expect(differs(now.issues, replay(SAMPLE, now.log)), 'the issues on disk are what the commands on disk lead to').toBe(false);
  await expect.poll(() => screen(p), 'the open tab shows what is on disk').toEqual(lines(now));
  return now;
}

async function twoTabs(a: Page): Promise<[Page, Page]> {
  const b = await a.context().newPage();
  await a.addInitScript(traps);
  await a.goto('tab/?name=A');
  await b.goto('tab/?name=B');
  for (const p of [a, b]) await expect.poll(() => screen(p)).toEqual(SAMPLE.map((i) => `${i.id} | ${i.title} | Todo`));
  return [a, b];
}

const toast = (p: Page) => p.locator('[data-toast]');
async function press(p: Page, ...keys: string[]): Promise<void> {
  for (const k of keys) await p.keyboard.press(k);
}
const ALL_TO_DONE = ['x', 'Shift+ArrowDown', 'Shift+ArrowDown', 's'];   // then 4

/**
 * Presses a key and kills the tab's process at its nth write to the database, or just after the commit.
 * The page stops itself there in an endless loop, so nothing after that point can run.
 */
async function pressAndDie(p: Page, key: string, point: number | 'commit'): Promise<void> {
  const cdp = await p.context().newCDPSession(p);   // a stopped page could not open one any more
  const frozen = p.waitForEvent('console', (m) => m.text() === 'frozen');
  await p.evaluate((at) => { (window as unknown as Traps).stopAt = at; }, point);
  void p.keyboard.press(key).catch(() => undefined);
  await frozen;
  const dead = p.waitForEvent('crash');
  void cdp.send('Page.crash').catch(() => undefined);
  await dead;
}

interface Traps { stopAt?: number | 'commit'; reloadAt?: number }
/** Must run before the page's own scripts: its listeners have to be the first ones on every transaction. */
function traps(): void {
  const w = window as unknown as Traps;
  const stop = (): never => { console.log('frozen'); for (;;); };
  let n = 0;
  const start = IDBDatabase.prototype.transaction;
  IDBDatabase.prototype.transaction = function (...args: Parameters<typeof start>) {
    const t = start.apply(this, args);
    if (t.mode === 'readwrite') t.addEventListener('complete', () => { if (w.stopAt === 'commit') stop(); });
    return t;
  };
  for (const name of ['put', 'add'] as const) {
    const write = IDBObjectStore.prototype[name];
    IDBObjectStore.prototype[name] = function (...args: Parameters<typeof write>) {
      const r = write.apply(this, args);
      r.addEventListener('success', () => { 
        if (typeof w.stopAt === 'number' && ++n === w.stopAt) stop();
        if (w.reloadAt && ++n === w.reloadAt) {
          location.reload();
          const hold = (): void => { this.count().onsuccess = hold; };   // a slow disk: the save is still open when the page goes
          hold();
        }
      });
      return r;
    };
  }
}

for (const point of [1, 2, 3, 4, 'commit'] as const) {
  test(`edit of three issues, tab killed at ${point === 'commit' ? 'the commit' : `write ${point} of 4`}`, async ({ page }) => {
    const [a, b] = await twoTabs(page);
    await press(a, ...ALL_TO_DONE);
    await pressAndDie(a, '4', point);
    const left = await agrees(b);
    expect([left.log.length, left.issues.filter((i) => i.status === 'Done').length], 'all of the command or none of it').toEqual(point === 'commit' ? [1, 3] : [0, 0]);
    await press(b, 's', '3');   // the dead tab does not block the other one
    await expect(toast(b)).toHaveText('ENG-40 set to In Review.');
    await agrees(b);
  });
}

for (const point of [1, 2, 3, 4, 5, 'commit'] as const) {
  test(`undo across tabs, tab killed at ${point === 'commit' ? 'the commit' : `write ${point} of 5`}`, async ({ page }) => {
    const [a, b] = await twoTabs(page);
    await press(a, ...ALL_TO_DONE, '4');
    await expect(toast(a)).toHaveText('3 issues set to Done.');
    await press(b, 'j', 'j', 's', '3');
    await expect(toast(b)).toHaveText('ENG-42 set to In Review.');
    const before = await agrees(b);
    await pressAndDie(a, 'ControlOrMeta+z', point);
    const left = await agrees(b);
    if (point === 'commit') expect(left.issues.map((i) => i.status)).toEqual(['Todo', 'Todo', 'In Review']);
    else expect(left).toEqual(before);
    await press(b, 'ControlOrMeta+z');
    await expect(toast(b)).toHaveText('ENG-42 restored.');
    expect((await agrees(b)).issues[2]?.status, 'the undo of tab A is known to the undo of tab B').toBe(point === 'commit' ? 'Todo' : 'Done');
  });
}

test('reload at any moment during a save: all of it or none, and both tabs show it', async ({ page }) => {
  const [a, b] = await twoTabs(page);
  const seen = { all: 0, none: 0 };
  for (let n = 0; n < 30; n++) {
    const from = await agrees(a);
    const to = from.issues[0]?.status === 'Done' ? ['Todo', '1'] as const : ['Done', '4'] as const;
    await press(a, ...ALL_TO_DONE);
    // half of the reloads start at one of the four writes, the others 0 to 14 ms after the key
    const loaded = a.waitForEvent('load');
    await a.evaluate(([key, ms, at]) => {
      document.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }));
      if (at) (window as unknown as Traps).reloadAt = at;
      else setTimeout(() => location.reload(), ms);
    }, [to[1], n % 15, n % 2 && (n >> 1) % 4 + 1] as const).catch(() => undefined);
    await loaded;
    await expect(a.locator('[data-issue]')).toHaveCount(3);
    const left = await agrees(a);
    await agrees(b);
    const changed = left.issues.filter((i) => i.status === to[0]).length;
    expect([0, 3]).toContain(changed);
    expect(left.log.length - from.log.length).toBe(changed ? 1 : 0);
    seen[changed ? 'all' : 'none']++;
  }
  expect(seen.all, 'the test must see both').toBeGreaterThan(5);
  expect(seen.none, 'the test must see both').toBeGreaterThan(5);
  console.log(`reload during a save: ${seen.all} saved, ${seen.none} not saved, 0 half saved`);
});

test('after every step of a random list, a fresh load shows what the tab showed before', async ({ page }) => {
  const [a, b] = await twoTabs(page);
  const rnd = generator(20261226);
  const upTo = (n: number) => Math.floor(rnd() * n);
  let undos = 0;
  for (let n = 0; n < 40; n++) {
    const p = rnd() < 0.5 ? a : b;
    const kind = rnd();
    if (kind < 0.35) { await press(p, 'ControlOrMeta+z'); undos++; }
    else {
      const row = upTo(3);
      for (let i = 0; i < row; i++) await p.keyboard.press('j');
      if (kind < 0.75) {
        const now = (await disk(p)).issues[row]?.status;
        const others = ['Todo', 'In Progress', 'In Review', 'Done'].flatMap((s, i) => (s === now ? [] : [String(i + 1)]));
        await press(p, 's', others[upTo(3)] ?? '1');
      } else {
        await press(p, 'r', 'ControlOrMeta+a');
        await p.keyboard.type(`Title ${n}`);
        await p.keyboard.press('Enter');
      }
    }
    await expect(toast(p)).toBeVisible();
    for (const q of [a, b]) await agrees(q);
    const shown = await screen(p);
    await p.reload();
    await expect.poll(() => screen(p)).toEqual(shown);
  }
  expect(undos).toBeGreaterThan(5);
});
