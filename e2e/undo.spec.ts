import AxeBuilder from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';

/** Any console error, page error or failed request fails the test. */
const test = base.extend<{ quiet: void }>({
  quiet: [async ({ context }, use) => {
    const bad: string[] = [];
    context.on('console', (m) => { if (m.type() === 'error') bad.push(m.text()); });
    context.on('weberror', (e) => bad.push(String(e.error())));
    context.on('requestfailed', (r) => bad.push(`${r.url()} ${r.failure()?.errorText ?? ''}`));
    context.on('response', (r) => { if (r.status() >= 400) bad.push(`${r.status()} ${r.url()}`); });
    await use();
    expect(bad).toEqual([]);
  }, { auto: true }],
});

const rows = (p: Page) => p.locator('[data-issue]').evaluateAll((els) => els.map((e) => [e.getAttribute('data-issue'), e.querySelector('[data-title]')?.textContent, e.querySelector('[data-status]')?.getAttribute('data-status')].join(' | ')));
const START = ['ENG-40 | Search forgets the last filter | Todo', 'ENG-41 | Login button jumps | Todo', 'ENG-42 | Export drops the last row | Todo'];
const AFTER = ['ENG-40 | Search forgets the last filter | Todo', 'ENG-41 | Login button jumps on iPhone | Todo', 'ENG-42 | Export drops the last row | In Review'];

async function twoTabs(first: Page): Promise<[Page, Page]> {
  const second = await first.context().newPage();
  await first.goto('tab/?name=A');
  await second.goto('tab/?name=B');
  for (const p of [first, second]) await expect.poll(() => rows(p)).toEqual(START);
  return [first, second];
}

async function playTheTest(a: Page, b: Page): Promise<void> {
  await a.bringToFront();
  await a.keyboard.press('x');
  await a.keyboard.press('Shift+ArrowDown');
  await a.keyboard.press('Shift+ArrowDown');
  await a.keyboard.press('s');
  await a.keyboard.press('4');
  await expect.poll(() => rows(b)).toEqual(START.map((r) => r.replace('Todo', 'Done')));
  await b.bringToFront();
  await b.keyboard.press('j');
  await b.keyboard.press('r');
  await b.keyboard.press('ControlOrMeta+a');
  await b.keyboard.type('Login button jumps on iPhone');
  await b.keyboard.press('Enter');
  await b.keyboard.press('j');
  await b.keyboard.press('s');
  await b.keyboard.press('3');
  await expect.poll(async () => (await rows(a))[2]).toContain('In Review');
  await a.bringToFront();
  await a.keyboard.press('ControlOrMeta+z');
}

test('two real tabs, keyboard only: undo keeps the work of the other tab', async ({ page }) => {
  const [a, b] = await twoTabs(page);
  await playTheTest(a, b);
  await expect(a.locator('[data-toast]')).toHaveText('2 of 3 restored. ENG-42 was changed in another tab.');
  for (const p of [a, b]) await expect.poll(() => rows(p)).toEqual(AFTER);
});

test('a later undo in tab B does not bring back what tab A had undone', async ({ page }) => {
  const [a, b] = await twoTabs(page);
  await playTheTest(a, b);
  await expect.poll(() => rows(b)).toEqual(AFTER);
  await b.bringToFront();
  await b.keyboard.press('ControlOrMeta+z');
  await expect.poll(async () => (await rows(a))[2]).toBe(START[2]);
  await b.keyboard.press('ControlOrMeta+z');
  for (const p of [a, b]) await expect.poll(() => rows(p)).toEqual(START);
});

test('issues and undo history survive a refresh', async ({ page }) => {
  const [a, b] = await twoTabs(page);
  await a.keyboard.press('s');
  await a.keyboard.press('4');
  await expect.poll(async () => (await rows(b))[0]).toContain('Done');
  await a.evaluate(() => document.fonts.ready.then(() => undefined));   // a reload during a font download would count as a failed request
  await a.reload();
  await expect.poll(async () => (await rows(a))[0]).toContain('Done');
  await a.keyboard.press('ControlOrMeta+z');
  for (const p of [a, b]) await expect.poll(() => rows(p)).toEqual(START);
  await a.keyboard.press('ControlOrMeta+z');
  await expect(a.locator('[data-toast]')).toHaveText('Nothing left to undo in this tab.');
  await a.keyboard.press('ControlOrMeta+z');
  await expect(a.locator('[data-toast]')).toHaveText("Still nothing. The other tab's work is not yours to undo.");
});

/** From now on every write in this page fails, until `heal`. */
const breakStorage = (page: Page) => page.evaluate(() => {
  const put = IDBObjectStore.prototype.put;
  const w = Object.assign(window, { tries: 0, heal: () => { IDBObjectStore.prototype.put = put; } });
  IDBObjectStore.prototype.put = function () { w.tries++; throw new DOMException('disk full', 'QuotaExceededError'); };
});
const heal = (page: Page) => page.evaluate(() => (window as unknown as { heal: () => void }).heal());
const tries = (page: Page) => page.evaluate(() => (window as unknown as { tries: number }).tries);

test('a write that fails says "Not saved" and can be retried', async ({ page }) => {
  await page.goto('tab/?name=A');
  await expect.poll(() => rows(page)).toEqual(START);
  await breakStorage(page);
  await page.keyboard.press('s');
  await page.keyboard.press('4');
  await expect(page.getByRole('status')).toContainText('Not saved');
  await expect(page.locator('[data-issue="ENG-40"]')).toContainText('Not saved');
  const before = await tries(page);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect.poll(() => tries(page)).toBeGreaterThan(before);   // storage must not heal while this retry still runs
  await expect(page.getByRole('status')).toContainText('Not saved');
  await heal(page);
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status')).toContainText('Saved.');
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.reload();
  await expect.poll(async () => (await rows(page))[0]).toContain('Done');
});

test('a double click on Retry saves the change and does not undo it', async ({ page }) => {
  await page.goto('tab/?name=A');
  await expect.poll(() => rows(page)).toEqual(START);
  await breakStorage(page);
  await page.keyboard.press('s');
  await page.keyboard.press('4');
  const box = await page.getByRole('button', { name: 'Retry' }).boundingBox();
  if (!box) throw new Error('no Retry button');
  await heal(page);
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('status')).toContainText('Saved.');
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await page.waitForTimeout(300);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  await page.reload();
  await expect.poll(async () => (await rows(page))[0]).toContain('Done');
});

test('keys belong to the text while a title is typed', async ({ page }) => {
  await page.goto('tab/?name=A');
  await expect.poll(() => rows(page)).toEqual(START);
  await page.keyboard.press('r');
  await page.keyboard.press('End');
  await page.keyboard.type(' jxs?');
  await page.keyboard.press('Enter');
  await expect.poll(async () => (await rows(page))[0]).toBe('ENG-40 | Search forgets the last filter jxs? | Todo');
  await expect(page.locator('[data-issue="ENG-40"] [data-title]')).toBeFocused();
  await page.keyboard.press('r');
  await page.keyboard.press('ControlOrMeta+a');
  await page.keyboard.press('Delete');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('status')).toContainText('An issue needs a title.');
  await page.keyboard.press('Escape');
  await expect.poll(async () => (await rows(page))[0]).toContain('jxs?');
});

test('mouse only, in one tab', async ({ page }) => {
  await page.goto('tab/?name=A');
  await page.getByRole('checkbox', { name: 'Select ENG-41' }).click();
  await page.getByRole('checkbox', { name: 'Select ENG-42' }).click();
  await page.getByRole('button', { name: 'Set status' }).click();
  await page.getByRole('group').getByRole('button', { name: 'In Progress' }).click();
  await expect(page.locator('[data-toast]')).toHaveText('2 issues set to In Progress.');
  await page.getByRole('button', { name: 'Undo' }).click();
  await expect(page.locator('[data-toast]')).toHaveText('2 of 2 restored.');
  await expect.poll(() => rows(page)).toEqual(START);
});

for (const [width, height] of [[1280, 800], [768, 1024], [390, 844], [360, 740]] as const) {
  test(`the button runs the test, ${width} px wide`, async ({ page }, info) => {
    await page.setViewportSize({ width, height });
    await page.goto('');
    await expect(page.frameLocator('iframe[title="Tab B"]').locator('[data-issue]')).toHaveCount(3);
    await page.screenshot({ path: info.outputPath('before.png'), fullPage: true });
    for (let n = 0; n < (width === 1280 ? 2 : 1); n++) {
      await page.getByRole('button', { name: n ? 'Run it again' : 'Run the test' }).click();
      await expect(page.getByRole('button', { name: 'Running' })).toBeDisabled();
      await expect(page.getByRole('heading', { name: "The other tab's work is still there" })).toBeVisible({ timeout: 25_000 });
      await expect(page.getByText('✓ Yes')).toHaveCount(4);
    }
    await page.getByRole('button', { name: 'Check 2,000 random histories' }).click();
    await expect(page.getByText('0 wrong.')).toBeVisible();
    await page.screenshot({ path: info.outputPath('after.png'), fullPage: true });
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    for (const f of page.frames()) expect(await f.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).analyze()).violations.map((v) => `${v.id}: ${v.nodes.map((x) => x.target).join(' ')}`)).toEqual([]);
  });
}

test('both pages say that this is an educational Clone Hackathon build', async ({ page }) => {
  for (const path of ['', 'tab/?name=C']) {
    await page.setViewportSize({ width: 360, height: 740 });
    await page.goto(path);
    await expect(page.locator('[data-issue]').or(page.getByRole('button', { name: 'Run the test' })).first()).toBeVisible();
    await expect(page.locator('[data-label]')).toHaveText('Clone Hackathon build, educational');
    await expect(page.locator('[data-label]')).toBeInViewport({ ratio: 1 });
  }
});

test('with reduced motion the test still runs', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('');
  await page.getByRole('button', { name: 'Run the test' }).click();
  await expect(page.getByText('✓ Yes')).toHaveCount(4, { timeout: 25_000 });
});

test('the check can fail: a wrong status in one tab is shown as "No"', async ({ page }) => {
  await page.goto('');
  const b = page.frameLocator('iframe[title="Tab B"]');
  await expect(b.locator('[data-issue]')).toHaveCount(3);
  await page.getByRole('button', { name: 'Run the test' }).click();
  // a third writer moves ENG-40 as soon as tab A has undone its change
  await b.locator('body').evaluate(() => new Promise<void>((done) => {
    const seen = setInterval(() => {
      const s = document.querySelector<HTMLElement>('[data-issue="ENG-42"] [data-status]')?.dataset['status'];
      const row = document.querySelector<HTMLElement>('[data-issue="ENG-40"] [data-status]');
      if (s !== 'In Review' || !row) return;
      clearInterval(seen);
      row.dataset['status'] = 'In Progress';   // what the check reads
      new MutationObserver(() => { if (row.dataset['status'] !== 'In Progress') row.dataset['status'] = 'In Progress'; }).observe(row, { attributes: true });
      done();
    }, 20);
  }));
  await expect(page.getByRole('heading', { name: '1 of 4 checks failed' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText('✗ No')).toHaveCount(1);
});

test('without JavaScript the page still says what it proves', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto(process.env['URL'] ?? 'http://127.0.0.1:8973/');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText("Undo that keeps the other tab's work");
  await expect(page.locator('[data-label]')).toHaveText('Clone Hackathon build, educational');
  // A text selector skips noscript, so this one asks for the paragraph itself.
  const result = page.locator('noscript p').first();
  await expect(result).toBeVisible();
  await expect(result).toContainText('2 of 3 restored. ENG-42 was changed in another tab.');
  await context.close();
});

test('the first screen does not move when the script takes over', async ({ page }) => {
  await page.goto('');
  await expect(page.getByRole('button', { name: 'Run the test' })).toBeVisible();
  const shift = await page.evaluate(() => new Promise<number>((done) => {
    let sum = 0;
    new PerformanceObserver((list) => { for (const e of list.getEntries()) sum += (e as PerformanceEntry & { value: number }).value; }).observe({ type: 'layout-shift', buffered: true });
    setTimeout(() => done(sum), 800);
  }));
  expect(shift).toBeLessThan(0.02);
});
