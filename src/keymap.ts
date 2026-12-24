/** One list drives the keys and the help sheet, so they cannot disagree. */
export type Action = 'down' | 'up' | 'extendDown' | 'extendUp' | 'select' | 'status' | 'rename' | 'undo' | 'clear' | 'help';

export interface Binding {
  action: Action;
  show: string;
  text: string;
  hit: (e: KeyboardEvent) => boolean;
}

const plain = (e: KeyboardEvent): boolean => !e.ctrlKey && !e.metaKey && !e.altKey;
const letter = (e: KeyboardEvent, k: string): boolean => plain(e) && e.key.toLowerCase() === k;

export const KEYS: readonly Binding[] = [
  { action: 'extendDown', show: 'Shift ↓', text: 'Select downwards', hit: (e) => plain(e) && e.shiftKey && e.key === 'ArrowDown' },
  { action: 'extendUp', show: 'Shift ↑', text: 'Select upwards', hit: (e) => plain(e) && e.shiftKey && e.key === 'ArrowUp' },
  { action: 'down', show: 'J or ↓', text: 'Next issue', hit: (e) => letter(e, 'j') || (plain(e) && e.key === 'ArrowDown') },
  { action: 'up', show: 'K or ↑', text: 'Previous issue', hit: (e) => letter(e, 'k') || (plain(e) && e.key === 'ArrowUp') },
  { action: 'select', show: 'X', text: 'Select or unselect', hit: (e) => letter(e, 'x') },
  { action: 'status', show: 'S', text: 'Set status', hit: (e) => letter(e, 's') },
  { action: 'rename', show: 'R', text: 'Rename', hit: (e) => letter(e, 'r') },
  { action: 'undo', show: 'Ctrl Z', text: 'Undo in this tab', hit: (e) => (e.ctrlKey || e.metaKey) && !e.shiftKey && e.key.toLowerCase() === 'z' },
  { action: 'clear', show: 'Esc', text: 'Clear the selection', hit: (e) => e.key === 'Escape' },
  { action: 'help', show: '?', text: 'Show the keys', hit: (e) => plain(e) && e.key === '?' },
];
