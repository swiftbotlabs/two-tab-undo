import type { ReactNode } from 'react';
import type { Status } from './core';

const RING = 'M8 1.75a6.25 6.25 0 1 0 0 12.5a6.25 6.25 0 0 0 0-12.5z';
const LOOK: Record<Status, { box: string; icon: ReactNode }> = {
  Todo: { box: 'bg-panel text-mut border-line', icon: <path d={RING} fill="none" stroke="currentColor" strokeWidth="1.6" /> },
  'In Progress': {
    box: 'bg-warn-soft text-warn border-transparent',
    icon: <><path d={RING} fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 4.2a3.8 3.8 0 0 1 0 7.6z" fill="currentColor" /></>,
  },
  'In Review': {
    box: 'bg-b-soft text-b border-transparent',
    icon: <><path d={RING} fill="none" stroke="currentColor" strokeWidth="1.6" /><path d="M8 4.2a3.8 3.8 0 1 1-3.8 3.8H8z" fill="currentColor" /></>,
  },
  Done: {
    box: 'bg-ok-soft text-ok border-transparent',
    icon: <><path d={RING} fill="currentColor" stroke="currentColor" strokeWidth="1.6" /><path d="M5.2 8.2l2 2 3.7-4.1" fill="none" stroke="#fff" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></>,
  },
};

export function StatusMark({ status, bare = false }: { status: Status; bare?: boolean }) {
  const look = LOOK[status];
  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] font-medium ${bare ? '' : `h-7 rounded-full border px-2.5 ${look.box}`}`}>
      <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden="true">{look.icon}</svg>
      {status}
    </span>
  );
}

const TAB: Record<string, string> = { A: 'text-a', B: 'text-b' };
export const TabName = ({ tab, first = false }: { tab: string; first?: boolean }) => <b className={`font-semibold ${TAB[tab] ?? 'text-c'}`}>{first ? 'Tab' : 'tab'} {tab}</b>;

export const Key = ({ children }: { children: ReactNode }) => (
  <kbd className="rounded border border-b-2 border-line bg-panel px-1.5 py-px font-mono text-[11.5px] whitespace-nowrap">{children}</kbd>
);

/** Every page of this build says what it is. `index.html` holds the same line for the time before the script runs. */
export const BuildLabel = () => <p data-label className="mb-3 inline-block rounded-full border border-line bg-panel px-3 py-1 text-[13px] leading-[18px] font-medium text-mut">Clone Hackathon build, educational</p>;

const SHAPE = 'inline-flex min-h-11 items-center justify-center gap-2 rounded-control px-4 text-[15px] font-medium whitespace-nowrap transition-colors disabled:opacity-60';
export const button = {
  main: `${SHAPE} bg-ink text-white hover:bg-[#2c323b]`,
  quiet: `${SHAPE} border border-line bg-panel hover:border-mut`,
  bar: 'inline-flex min-h-9 items-center rounded-control border border-line bg-panel px-3 text-[13px] font-medium whitespace-nowrap hover:border-mut pointer-coarse:min-h-11',
};
