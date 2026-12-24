import type { Issue } from './core';

const row = (id: string, sort: number, title: string): Issue => ({
  id,
  sort,
  title,
  status: 'Todo',
  stamps: { title: '', status: '' },
  rev: 0,
});

export const SAMPLE: readonly Issue[] = [
  row('ENG-40', 1, 'Search forgets the last filter'),
  row('ENG-41', 2, 'Login button jumps'),
  row('ENG-42', 3, 'Export drops the last row'),
];

export const NEW_TITLE = 'Login button jumps on iPhone';
