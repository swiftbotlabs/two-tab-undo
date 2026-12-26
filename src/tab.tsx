import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './app.css';
import { List } from './List';
import { BuildLabel } from './parts';
import { takeOrders } from './remote';
import { letter, start } from './store';

const root = document.getElementById('root');
if (!root) throw new Error('no #root in the page');
const framed = parent !== window;

document.title = `Tab ${letter}, two-tab undo`;
if (framed) takeOrders();
void start();

createRoot(root).render(
  <StrictMode>
    {framed ? <div className="h-dvh bg-panel"><List /></div> : (
      <main className="mx-auto flex h-dvh max-w-[760px] flex-col px-4 py-5">
        <div><BuildLabel /></div>
        <h1 className="text-[20px] font-semibold tracking-[-0.015em]">Tab {letter}</h1>
        <p className="mt-1 mb-4 text-[14.5px] text-mut">The same three issues as on the <a className="underline underline-offset-4" href="../">test page</a>. Change one here and watch the other tabs follow.</p>
        <div className="min-h-[230px] overflow-hidden rounded-card border border-line bg-panel"><List /></div>
      </main>
    )}
  </StrictMode>,
);
