import { defineConfig } from 'vite';
import { versioning } from './tools/build/versioning.ts';

export default defineConfig({
  base: './',
  plugins: [versioning()],
  server: {
    host: true,
    port: 5173,
    // dev tools write screenshots, builds and logs there: no reloads for them
    watch: { ignored: ['**/tmp/**', '**/dist/**', '**/test-results/**', '**/ref/**', '**/android/**'] },
  },
  preview: {
    host: true,
    port: 4173,
  },
  build: {
    target: 'es2022',
    outDir: 'dist',
    assetsInlineLimit: 0,
    sourcemap: true,
  },
});
