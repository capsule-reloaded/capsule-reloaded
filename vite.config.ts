import { defineConfig, type Plugin } from 'vite';
import type { Server } from 'node:http';
import { attachSignaling } from './server/lan-server.ts';
import { versioning } from './tools/build/versioning.ts';

/** The LAN server's relay for the room handshake (/signal) on the dev and preview servers too (network games). */
function signaling(): Plugin {
  return {
    name: 'capsule-signaling',
    configureServer(server) {
      if (server.httpServer) attachSignaling(server.httpServer as Server);
    },
    configurePreviewServer(server) {
      if (server.httpServer) attachSignaling(server.httpServer as Server);
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [signaling(), versioning()],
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
