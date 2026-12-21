import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

const proxy = {
  '/api': {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
  },
  // Speech traffic is routed through Express so the existing JWT auth guard
  // protects it. Express adds its private service token server-side.
  '/speech': {
    target: 'http://127.0.0.1:5000',
    changeOrigin: true,
    rewrite: path => path.replace(/^\/speech/, '/api/speech'),
  },
};

export default defineConfig({
  plugins: [react()],
  // Colab uses the production preview server; the development proxy remains
  // available only for explicit local development.
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    hmr: false,
    proxy,
  },
  preview: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    allowedHosts: true,
    proxy,
  },
});
