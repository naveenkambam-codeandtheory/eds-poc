import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// EDS has no build step: the bundle is committed to /tools/integrity-checker with stable file names,
// and loaded by the hand-written shell /tools/integrity-checker.html.
export default defineConfig({
  plugins: [react()],
  base: './',
  build: {
    outDir: '../../tools/integrity-checker',
    emptyOutDir: true,
    cssCodeSplit: false,
    rollupOptions: {
      input: 'src/main.tsx',
      output: { entryFileNames: 'app.js', assetFileNames: 'app[extname]', inlineDynamicImports: true },
    },
  },
  server: { port: 3000 },
});
