import { useRef, useState, type ReactNode } from 'react';
import { BuildLabel, button, StatusMark, TabName, Key } from './parts';
import type { Status } from './core';
import { checkRandomHistories, type Report } from './random';
import { order, ready, until, type Shown } from './remote';
import { NEW_TITLE, SAMPLE } from './sample';
import { reset } from './store';

const TOAST = '2 of 3 restored. ENG-42 was changed in another tab.';
const WANT: { id: string; title: string; status: Status; why: string }[] = [
  { id: 'ENG-40', title: SAMPLE[0]?.title ?? '', status: 'Todo', why: 'Only tab A touched it' },
  { id: 'ENG-41', title: NEW_TITLE, status: 'Todo', why: 'Keeps the title from tab B' },
  { id: 'ENG-42', title: SAMPLE[2]?.title ?? '', status: 'In Review', why: 'Tab B moved it after tab A' },
];
const STEPS: ReactNode[] = [
  <><TabName tab="A" first /> selects all three and sets them to Done</>,
  <><TabName tab="B" first /> renames ENG-41 and moves ENG-42 to In Review</>,
  <><TabName tab="A" first /> presses undo</>,
];

type Phase = { at: 'idle' } | { at: 'running'; step: number } | { at: 'done'; a: Shown; b: Shown } | { at: 'failed'; why: string };

const shows = (s: Shown, want: { id: string; title: string; status: string }): boolean =>
  s.rows.some((r) => r.id === want.id && r.title === want.title && r.status === want.status);
const pause = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));

export function Page() {
  const a = useRef<HTMLIFrameElement>(null);
  const b = useRef<HTMLIFrameElement>(null);
  const [phase, setPhase] = useState<Phase>({ at: 'idle' });
  const running = phase.at === 'running';

  async function run(): Promise<void> {
    try {
      setPhase({ at: 'running', step: 0 });
      await Promise.all([ready(a.current), ready(b.current)]);
      await reset();
      const fresh = (s: Shown): boolean => SAMPLE.every((i) => shows(s, i));
      await Promise.all([until(a.current, fresh), until(b.current, fresh)]);
      await pause(350);
      await order(a.current, 'markDone');
      await until(b.current, (s) => s.rows.every((r) => r.status === 'Done'));
      await pause(900);
      setPhase({ at: 'running', step: 1 });
      await order(b.current, 'renameAndMove');
      await until(a.current, (s) => s.rows.some((r) => r.title === NEW_TITLE) && s.rows.some((r) => r.status === 'In Review'));
      await pause(1100);
      setPhase({ at: 'running', step: 2 });
      await order(a.current, 'undo');
      const good = (s: Shown): boolean => WANT.every((w) => shows(s, w));
      const [sa, sb] = await Promise.all([until(a.current, good), until(b.current, good)]);
      setPhase({ at: 'done', a: sa, b: sb });
    } catch (e) {
      setPhase({ at: 'failed', why: e instanceof Error ? e.message : String(e) });
    }
  }

  async function startOver(): Promise<void> {
    try {
      await reset();
      setPhase({ at: 'idle' });
    } catch {
      setPhase({ at: 'failed', why: 'This browser does not allow storage for this page. A normal window works.' });
    }
  }

  return (
    <div className="mx-auto max-w-[1120px] px-4 pt-5 pb-10 sm:px-6 sm:pt-8">
      <main>
        <BuildLabel />
        <h1 className="max-w-[20ch] text-[28px] leading-[1.1] font-semibold tracking-[-0.025em] text-balance sm:max-w-none sm:text-[40px]">Undo that keeps the other tab's work</h1>
        <p className="mt-2.5 max-w-[62ch] text-[15.5px] leading-[1.5] text-mut sm:mt-3 sm:text-[17px]">
          Two tabs change the same three issues. Then one of them presses undo. Only its own change should go back.
        </p>
        <div className="mt-4 flex flex-wrap items-center gap-2 sm:mt-5">
          <button type="button" className={button.main} disabled={running} onClick={() => void run()}>{running ? 'Running' : phase.at === 'done' ? 'Run it again' : 'Run the test'}</button>
          <button type="button" className={button.quiet} disabled={running} onClick={() => void startOver()}>Reset</button>
          <a href="tab/?name=C" target="_blank" rel="noopener" className="inline-flex min-h-11 items-center text-[15px] underline decoration-line decoration-2 underline-offset-4 hover:decoration-mut sm:px-2">Open a real third tab</a>
        </div>

        <ol className="mt-4 grid gap-1 text-[14px] leading-5 sm:mt-6 sm:grid-cols-3 sm:gap-4">
          {STEPS.map((text, n) => {
            const past = phase.at === 'done' || (running && n < phase.step);
            const now = running && n === phase.step;
            return (
              <li key={n} aria-current={now ? 'step' : undefined} className={`flex gap-2 border-line sm:border-t-2 sm:pt-2 ${now ? 'font-medium sm:border-ink' : past ? 'sm:border-ok' : 'text-mut'}`}>
                <span aria-hidden="true" className={`mt-px grid size-[18px] shrink-0 place-items-center rounded-full text-[11px] font-semibold ${past ? 'bg-ok text-white' : now ? 'bg-ink text-white' : 'bg-line text-ink'}`}>{past ? '✓' : n + 1}</span>
                <span>{text}</span>
              </li>
            );
          })}
        </ol>

        <div className="mt-4 grid gap-3 sm:gap-5 md:grid-cols-2">
          <Tab name="A" frame={a} />
          <Tab name="B" frame={b} />
        </div>

        <Result phase={phase} />
        <How />
      </main>
      <Foot />
    </div>
  );
}

function Tab({ name, frame }: { name: 'A' | 'B'; frame: React.RefObject<HTMLIFrameElement | null> }) {
  return (
    <section className={`overflow-hidden rounded-card border bg-panel ${name === 'A' ? 'border-a/45' : 'border-b/45'}`}>
      <h2 className={`px-3.5 py-1.5 text-[13.5px] font-semibold ${name === 'A' ? 'bg-a-soft text-a' : 'bg-b-soft text-b'}`}>Tab {name}</h2>
      <iframe ref={frame} src={`tab/?name=${name}`} title={`Tab ${name}`} className="block h-[230px] w-full" />
    </section>
  );
}

const Mark = ({ ok }: { ok: boolean }) => <span className={`font-semibold whitespace-nowrap ${ok ? 'text-ok' : 'text-a'}`}>{ok ? '✓ Yes' : '✗ No'}</span>;

function Result({ phase }: { phase: Phase }) {
  const done = phase.at === 'done' ? phase : null;
  const marks = done ? [...WANT.map((w) => shows(done.a, w) && shows(done.b, w)), done.a.toast === TOAST] : [];
  const failed = marks.filter((ok) => !ok).length;
  const verdict = !done ? '' : failed ? `${failed} of ${marks.length} checks failed` : 'The other tab\'s work is still there';
  return (
    <section aria-labelledby="result" className="mt-7 sm:mt-9">
      <h2 id="result" className="text-[20px] font-semibold tracking-[-0.015em]">
        {verdict || 'What must be true after the undo'}
      </h2>
      <p role="status" className="sr-only">{verdict}</p>
      {phase.at === 'failed' ? <p role="alert" className="mt-2 text-a">The test stopped: {phase.why}</p> : null}
      <table className="mt-3 w-full border-collapse text-left text-[14px] leading-5">
        <thead><tr className="border-b border-ink text-[13px] text-mut">
          <th className="w-[74px] py-1.5 font-medium">Issue</th><th className="py-1.5 font-medium">After the undo</th><th className="hidden py-1.5 font-medium sm:table-cell">Why</th>
          <th className="w-[92px] py-1.5 text-right font-medium">On screen</th>
        </tr></thead>
        <tbody>
          {WANT.map((w, n) => (
            <tr key={w.id} className="border-b border-line align-top">
              <td className="py-2.5 font-mono text-[13px]">{w.id}</td>
              <td className="py-2 pr-2"><span className="flex flex-wrap items-center gap-x-2.5 gap-y-1"><StatusMark status={w.status} /><span>{w.title}</span></span></td>
              <td className="hidden py-2.5 text-mut sm:table-cell">{w.why}</td>
              <td className="py-2.5 text-right">{done ? <Mark ok={marks[n] ?? false} /> : <span className="text-mut">Not run yet</span>}</td>
            </tr>
          ))}
          <tr className="border-b border-line align-top">
            <td className="py-2.5">Message</td>
            <td className="py-2.5 pr-2">“{TOAST}”</td>
            <td className="hidden py-2.5 text-mut sm:table-cell">Undo says what it left alone</td>
            <td className="py-2.5 text-right">{done ? <Mark ok={marks[3] ?? false} /> : <span className="text-mut">Not run yet</span>}</td>
          </tr>
        </tbody>
      </table>
      <p className="mt-2.5 max-w-[75ch] text-[14px] leading-5 text-mut">The check reads the screens of both tabs. Each tab is its own page with its own memory. They share only the browser's storage and a message channel, like any two tabs.</p>
    </section>
  );
}

function How() {
  const [report, setReport] = useState<Report | null>(null);
  const H = 'text-[15px] font-semibold';
  const P = 'mt-1 text-[14.5px] leading-[1.5] text-mut';
  return (
    <section aria-labelledby="how" className="mt-9 sm:mt-11">
      <h2 id="how" className="text-[20px] font-semibold tracking-[-0.015em]">How it works</h2>
      <div className="mt-3 grid gap-5 md:grid-cols-3 md:gap-7">
        <div><h3 className={H}>One way in</h3><p className={P}>Keys, mouse and this test all send a command. The screen changes first. Then the issues and the command are saved together, and the other tabs reload those rows.</p></div>
        <div><h3 className={H}>Every field knows who set it</h3><p className={P}>Under each title you can see which tab last set a field. Undo puts the old value back only where that mark is still its own.</p></div>
        <div><h3 className={H}>The case our plan missed</h3><p className={P}>After the test, press Undo in tab B. ENG-42 goes to Todo. With the rule in our first plan it would go back to Done, a change that tab A had already undone. Building this page showed us the gap.</p></div>
      </div>
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-panel px-4 py-3">
        <button type="button" className={button.quiet} onClick={() => setReport(checkRandomHistories(2000, Date.now()))}>Check 2,000 random histories</button>
        <p role="status" className="min-w-0 basis-60 grow text-[14.5px] leading-5">
          {report
            ? <><b className={`font-semibold ${report.wrong ? 'text-a' : 'text-ok'}`}>{report.wrong.toLocaleString('en')} wrong.</b> {report.edits.toLocaleString('en')} edits and {report.undos.toLocaleString('en')} undos from three tabs. After every step, each field held the value of the last edit that was not undone.</>
            : <span className="text-mut">Three tabs edit and undo at random. After every step the issues must look as if the undone edits never happened.</span>}
        </p>
      </div>
      <p className="mt-4 text-[14px] leading-6 text-mut pointer-coarse:hidden">By hand: click into a tab, then <Key>J</Key> <Key>K</Key> move, <Key>X</Key> select, <Key>S</Key> status, <Key>R</Key> rename, <Key>Ctrl Z</Key> undo, <Key>?</Key> all keys. A refresh keeps the issues and each tab's undo history.</p>
    </section>
  );
}

export function Foot() {
  const L = 'underline decoration-line decoration-2 underline-offset-4 hover:decoration-mut';
  return (
    <footer className="mt-10 border-t border-line pt-4 text-[14px] leading-6 text-mut">
      <p>Round 1 proof of one idea in our Clone Hackathon plan. Not a finale build. By <a className={L} href="https://github.com/swiftbotlabs">Swift Bot Labs</a>, made with Claude Code.</p>
      <p className="mt-1 flex flex-wrap gap-x-5">
        <a className={L} href="https://github.com/swiftbotlabs/two-tab-undo">Code and tests</a>
        <a className={L} href="clip">The test on video (1 min)</a>
        <a className={L} href="plan.pdf">The plan (PDF)</a>
        <a className={L} href="https://stealmas.netlify.app">Stealmas</a>
        <a className={L} href="https://dresscode.swiftbotlab.workers.dev">Dresscode</a>
        <a className={L} href="https://apps.swiftbotlab.workers.dev/cosign/">Cosign</a>
      </p>
    </footer>
  );
}
