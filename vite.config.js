import { defineConfig } from 'vite';

// turnaround.html is a development-only viewer, so only index.html is built for production.
export default defineConfig({
  build: {
    target: 'es2022', // characters.js loads its assets with top-level await
    chunkSizeWarningLimit: 900, // three.js
  },
});
