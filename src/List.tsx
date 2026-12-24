import { useEffect, useRef, type ReactNode } from 'react';
import { STATUSES, type Field, type Issue } from './core';
import { KEYS, type Action } from './keymap';
import { button, Key, StatusMark, TabName } from './parts';
import {
  cancelRename, clearSelection, finishRename, letter, move, openPanel, retry, setCursor, setStatus, startRename, targets, toggle, typeTitle, undoLast, useStore,
} from './store';

const act: Record<Action, () => void> = {
  down: () => move(1),
  up: () => move(-1),
  extendDown: () => move(1, true),
  extendUp: () => move(-1, true),
  select: () => {
    const { issues, cursor } = useStore.getState();
    const one = issues[cursor];
    if (one) toggle(one.id);
  },
  status: () => openPanel('status'),
  rename: () => startRename(),
  undo: () => void undoLast(),
  clear: clearSelection,
  help: () => openPanel('help'),
};

function onKey(e: KeyboardEvent): void {
  if (e.isComposing || (e.target instanceof HTMLInputElement && e.target.type === 'text')) return;   // while typing, keys belong to the text
  const { panel } = useStore.getState();
  if (panel !== 'none') {
    const n = Number(e.key);
    const status = panel === 'status' ? STATUSES[n - 1] : undefined;
    if (e.key === 'Escape') openPanel('none');
    else if (status) void setStatus(status);
    else return;
    e.preventDefault();
    return;
  }
  const hit = KEYS.find((k) => k.hit(e));
  if (!hit) return;
  e.preventDefault();
  act[hit.action]();
}

/** One tab: the list, and a bar under it that always says what just happened or what can be done. */
export function List() {
  const { ready, broken, issues } = useStore();
  useEffect(() => {
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);
  if (broken) return <p role="alert" className="p-4 text-[15px]">This browser does not allow storage for this page, so the test cannot run here. A normal window works. <span className="text-mut">({broken})</span></p>;
  return (
    <div className="flex h-full flex-col">
      <ul aria-label={`Issues in tab ${letter}`} aria-busy={!ready} className="grow divide-y divide-line overflow-y-auto">
        {ready ? issues.map((issue, n) => <Row key={issue.id} issue={issue} n={n} />) : null}
      </ul>
      <Bar />
      <Help />
    </div>
  );
}

function Row({ issue, n }: { issue: Issue; n: number }) {
  const picked = useStore((s) => s.selected.has(issue.id));
  const here = useStore((s) => s.cursor === n);
  const renaming = useStore((s) => (s.renaming?.id === issue.id ? s.renaming : null));
  const lost = useStore((s) => s.unsaved?.some((e) => e.issueId === issue.id) ?? false);
  const box = useRef<HTMLInputElement>(null);
  const title = useRef<HTMLButtonElement>(null);
  const was = useRef(here);
  const typed = useRef(false);

  useEffect(() => {   // J and K take the focus along, so a screen reader reads the row
    if (here && !was.current && !renaming && document.hasFocus()) box.current?.focus();
    was.current = here;
  }, [here, renaming]);
  useEffect(() => {   // after a rename the focus goes back to the title
    if (typed.current && !renaming && document.hasFocus()) title.current?.focus();
    typed.current = !!renaming;
  }, [renaming]);

  return (
    <li data-issue={issue.id} onFocus={() => setCursor(n)} className={`relative flex min-h-[56px] items-center gap-1 pr-2.5 ${picked ? 'bg-b-soft/55' : here ? 'bg-soft' : ''}`}>
      {here ? <span className="absolute inset-y-0 left-0 w-[3px] bg-ink" /> : null}
      {issue.rev > 0 ? <span key={issue.rev} aria-hidden="true" className="pointer-events-none absolute inset-0 animate-flash bg-[#ffe7a3]/60 opacity-0" /> : null}
      <label className="relative grid size-11 shrink-0 place-items-center">
        <input ref={box} type="checkbox" checked={picked} onChange={() => toggle(issue.id)} className="size-4 accent-ink" aria-label={`Select ${issue.id}`} />
      </label>
      <div className="relative min-w-0 grow py-1.5">
        {renaming ? (
          <input
            type="text" autoFocus value={renaming.value} maxLength={200} aria-label={`Title of ${issue.id}`}
            onChange={(e) => typeTitle(e.target.value)} onBlur={() => void finishRename(true)}
            onKeyDown={(e) => {
              if (e.nativeEvent.isComposing) return;
              if (e.key !== 'Enter' && e.key !== 'Escape') return;
              e.preventDefault();   // the focus moves to the title button now; the same Enter must not press it
              if (e.key === 'Enter') void finishRename();
              else cancelRename();
            }}
            className="-ml-1.5 h-7 w-full rounded border border-mut bg-panel px-1.5 text-[15px]"
          />
        ) : (
          <button ref={title} type="button" data-title onClick={() => startRename(issue.id)} title={issue.title} className="block max-w-full truncate text-left text-[15px] leading-6 font-medium hover:underline">
            {issue.title}
          </button>
        )}
        <p className="flex flex-wrap gap-x-2 text-[12.5px] leading-[18px] text-mut">
          <span className="font-mono text-[12px]">{issue.id}</span>
          {lost ? <span className="font-medium text-a">Not saved</span> : (['title', 'status'] as const).map((f) => <Stamp key={f} field={f} stamp={issue.stamps[f]} />)}
        </p>
      </div>
      <button type="button" data-status={issue.status} aria-label={`${issue.id} status: ${issue.status}. Change`} onClick={() => { useStore.setState((s) => ({ cursor: n, selected: s.selected.has(issue.id) ? s.selected : new Set<string>() })); openPanel('status'); }} className="relative flex min-h-11 shrink-0 items-center">
        <StatusMark status={issue.status} />
      </button>
    </li>
  );
}

/** Which tab last set this field. Undo looks at exactly this. */
function Stamp({ field, stamp }: { field: Field; stamp: string }): ReactNode {
  return stamp ? <span>{field} by <TabName tab={stamp.slice(0, 1)} /></span> : null;
}

function Bar() {
  const { toast, unsaved, panel, selected, ready } = useStore();
  if (!ready) return <div className="h-14 border-t border-line" />;
  let body: ReactNode;
  if (unsaved) body = (
    <>
      <span className="min-w-0 grow font-medium text-a">Not saved. The change is only on this screen.</span>
      <button type="button" className={button.bar} onClick={() => void retry()}>Retry</button>
    </>
  );
  else if (panel === 'status') body = <StatusPicker />;
  else if (toast) body = (
    <>
      <span key={toast.id} data-toast className="min-w-0 grow animate-rise font-medium">{toast.text}</span>
      {toast.canUndo ? <button type="button" className={button.bar} onClick={() => void undoLast()}>Undo</button> : null}
    </>
  );
  else if (selected.size) body = (
    <>
      <span className="grow font-medium">{selected.size} selected</span>
      <button type="button" className={button.bar} onClick={() => openPanel('status')}>Set status</button>
      <button type="button" className={button.bar} onClick={clearSelection}>Clear</button>
    </>
  );
  else body = (
    <>
      <span className="flex grow flex-wrap items-center gap-x-3 gap-y-1 text-mut pointer-coarse:hidden">
        <span><Key>J</Key> <Key>K</Key> move</span><span><Key>X</Key> select</span><span><Key>S</Key> status</span>
      </span>
      <span className="hidden grow text-mut pointer-coarse:block">Tap a box, a title or a status</span>
      <button type="button" className={button.bar} onClick={() => void undoLast()}>Undo</button>
      <button type="button" className={`${button.bar} pointer-coarse:hidden`} onClick={() => openPanel('help')} aria-label="Show the keys">?</button>
    </>
  );
  return <div role="status" aria-live="polite" className="flex min-h-14 shrink-0 items-center gap-2 border-t border-line bg-panel px-3 py-1.5 text-[13.5px] leading-[18px]">{body}</div>;
}

function StatusPicker() {
  const group = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const back = document.activeElement;
    const now = useStore.getState().issues.find((i) => i.id === targets()[0])?.status;
    if (document.hasFocus()) group.current?.querySelectorAll('button')[Math.max(0, STATUSES.findIndex((s) => s === now))]?.focus();
    return () => { if (back instanceof HTMLElement && document.hasFocus()) back.focus(); };
  }, []);
  return (
    <div
      ref={group} role="group" aria-label={`Status for ${targets().join(', ')}`} className="grid grow grid-cols-4 gap-1"
      onKeyDown={(e) => {
        const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
        if (!by) return;
        e.preventDefault();
        const all = [...(group.current?.querySelectorAll('button') ?? [])];
        all[(all.findIndex((b) => b === document.activeElement) + by + all.length) % all.length]?.focus();
      }}
    >
      {STATUSES.map((s) => (
        <button key={s} type="button" data-pick={s} onClick={() => void setStatus(s)} className="flex min-h-11 items-center justify-center rounded-control border border-line px-1 hover:border-mut max-[420px]:[&_svg]:hidden">
          <StatusMark status={s} bare />
        </button>
      ))}
    </div>
  );
}

function Help() {
  const open = useStore((s) => s.panel === 'help');
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open && !box.current?.open) box.current?.showModal();
    if (!open && box.current?.open) box.current.close();
  }, [open]);
  return (
    <dialog ref={box} onClose={() => openPanel('none')} aria-labelledby="keys" className="m-auto w-[min(92vw,420px)] rounded-card border border-line bg-panel p-4 text-ink backdrop:bg-ink/25">
      <div className="mb-2 flex items-center justify-between">
        <h2 id="keys" className="text-[15px] font-semibold">Keys in this tab</h2>
        <button type="button" className={button.bar} onClick={() => openPanel('none')}>Close</button>
      </div>
      <dl className="grid grid-cols-2 gap-x-5 text-[13px] max-[380px]:grid-cols-1">
        {KEYS.map((k) => <div key={k.action} className="flex items-center justify-between gap-2 border-b border-line py-1"><dt>{k.text}</dt><dd><Key>{k.show}</Key></dd></div>)}
      </dl>
    </dialog>
  );
}
