import { resolve } from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: resolve(__dirname, '../..'),
  resolve: {
    alias: {
      react: resolve(__dirname, 'node_modules/react'),
      'react-dom': resolve(__dirname, 'node_modules/react-dom'),
      msw: resolve(__dirname, 'node_modules/msw'),
    },
  },
  plugins: [react()],
  envDir: 'apps/web/test-env',
  test: {
    environment: 'jsdom',
    setupFiles: ['./apps/web/src/test-setup.ts'],
    include: [
      'packages/**/*.test.ts',
      'packages/**/*.test.tsx',
      'apps/web/src/**/*.test.ts',
      'apps/web/src/**/*.test.tsx',
    ],
  },
});
