import { resolve } from 'node:path';
import { copyFileSync } from 'node:fs';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const target = process.env.WEB_TARGET === 'admin' ? 'admin' : 'booking';

export default defineConfig({
  envDir: resolve(__dirname, '../..'),
  plugins: [
    react(),
    {
      name: 'spa-index',
      closeBundle() {
        copyFileSync(`dist/${target}/${target}.html`, `dist/${target}/index.html`);
      },
    },
  ],
  build: {
    outDir: `dist/${target}`,
    emptyOutDir: true,
    rollupOptions: {
      input: resolve(__dirname, `${target}.html`),
    },
  },
  server: {
    port: target === 'admin' ? 5174 : 5173,
    proxy: {
      '/api': 'http://127.0.0.1:8787',
    },
  },
});
