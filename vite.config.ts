import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import path from 'node:path';

const backend = 'http://localhost:3000';

export default defineConfig({
  root: 'client',
  plugins: [react(), tailwindcss()],
  resolve: { alias: { '@shared': path.resolve(__dirname, 'shared') } },
  build: { outDir: '../dist/client', emptyOutDir: true, sourcemap: false, target: 'es2020' },
  server: {
    port: 5173,
    host: true,
    proxy: {
      '/api': backend,
      '/media': backend,
      '/i/': backend,
      '/healthz': backend,
      '/socket.io': { target: backend, ws: true },
    },
  },
});
