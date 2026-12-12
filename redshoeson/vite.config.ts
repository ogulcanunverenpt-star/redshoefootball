import { defineConfig } from 'vite';

export default defineConfig({
  // The game is served at /game/ by the API server (see app.js static dist/).
  base: '/game/',
  build: {
    outDir: '../dist/game',
    emptyOutDir: true,
    assetsDir: 'assets',
  },
});
