import type { Status } from './core';
import { NEW_TITLE } from './sample';
import { cancelRename, openPanel, setStatus, startRename, toggle, typeTitle, finishRename, undoLast, useStore } from './store';

/**
 * The test page drives its two tabs through this. It does what a person would do, through the same
 * functions the keys use, slowly enough to follow, and it reports what the tab shows on screen.
 */
export type Order = 'hello' | 'markDone' | 'renameAndMove' | 'undo' | 'read';
export interface Shown {
  rows: { id: string; title: string; status: string }[];
  toast: string;
}

const wait = (ms: number): Promise<void> => new Promise((r) => setTimeout(r, ms));
const calm = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

export function readScreen(): Shown {
  return {
    rows: [...document.querySelectorAll<HTMLElement>('[data-issue]')].map((li) => ({
      id: li.dataset['issue'] ?? '',
      title: li.querySelector('[data-title]')?.textContent ?? '',
      status: li.querySelector<HTMLElement>('[data-status]')?.dataset['status'] ?? '',
    })),
    toast: document.querySelector('[data-toast]')?.textContent ?? '',
  };
}

async function pickStatus(status: Status): Promise<void> {
  openPanel('status');
  await wait(450);
  await setStatus(status);
}

const orders: Record<Order, () => Promise<void> | void> = {
  hello: () => undefined,
  read: () => undefined,
  async markDone() {
    for (const { id } of useStore.getState().issues) {
      toggle(id);
      await wait(220);
    }
    await pickStatus('Done');
  },
  async renameAndMove() {
    cancelRename();
    startRename('ENG-41');
    await wait(250);
    const from = useStore.getState().renaming?.value.length ?? 0;
    for (let n = calm() ? NEW_TITLE.length : from + 1; n <= NEW_TITLE.length; n++) {
      typeTitle(NEW_TITLE.slice(0, n));
      await wait(35);
    }
    await wait(250);
    await finishRename();
    await wait(500);
    toggle('ENG-42');
    await wait(250);
    await pickStatus('In Review');
  },
  undo: () => undoLast(),
};

/** In a tab: take orders from the page around it, and from nowhere else. */
export function takeOrders(): void {
  addEventListener('message', (e: MessageEvent<Order>) => {
    const port = e.ports[0];
    if (e.origin !== location.origin || e.source !== parent || !port || !Object.hasOwn(orders, e.data)) return;
    void Promise.resolve(orders[e.data]()).then(async () => {
      await wait(30);   // let the screen follow
      port.postMessage(readScreen());
    });
  });
}

/** In the page around it: give one order and wait for what the tab shows afterwards. */
export function order(frame: HTMLIFrameElement | null, what: Order, timeout = 9000): Promise<Shown> {
  return new Promise((resolve, reject) => {
    const target = frame?.contentWindow;
    if (!target) return reject(new Error('The tab is not loaded.'));
    const { port1, port2 } = new MessageChannel();
    const timer = setTimeout(() => { port1.close(); reject(new Error(`${frame.title} did not answer.`)); }, timeout);
    port1.onmessage = (e: MessageEvent<Shown>) => { clearTimeout(timer); port1.close(); resolve(e.data); };
    target.postMessage(what, location.origin, [port2]);
  });
}

/** A tab that is still loading does not answer yet: ask again. */
export async function ready(frame: HTMLIFrameElement | null): Promise<void> {
  for (let n = 0; ; n++) {
    try {
      const shown = await order(frame, 'hello', 500);
      if (shown.rows.length) return;
      await wait(100);
    } catch (e) {
      if (n > 20) throw e;
    }
    if (n > 60) throw new Error(`${frame?.title ?? 'A tab'} did not load.`);
  }
}

/** Waits until the tab shows what it should, then returns; after 4 seconds it returns what it shows. */
export async function until(frame: HTMLIFrameElement | null, good: (s: Shown) => boolean): Promise<Shown> {
  for (let n = 0; ; n++) {
    const shown = await order(frame, 'read');
    if (good(shown) || n > 40) return shown;
    await wait(100);
  }
}
