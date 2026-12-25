import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** The preview sends the same headers as the host, so the browser tests also cover the content policy. */
const headers = Object.fromEntries(
  readFileSync('public/_headers', 'utf8').split('\n\n')[0]!.split('\n').slice(1).map((line) => {
    const at = line.indexOf(':');
    return [line.slice(0, at).trim(), line.slice(at + 1).trim()];
  }),
);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  preview: { headers },
  build: { target: 'es2022', modulePreload: { polyfill: false }, rollupOptions: { input: ['index.html', 'tab/index.html'] } },
  test: { include: ['test/**/*.test.ts'] },
});
