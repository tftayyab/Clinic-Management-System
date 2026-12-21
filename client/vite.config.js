import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
const proxy = {
  '/api': { target: 'http://127.0.0.1:5000', changeOrigin: true },
  '/speech': { target: 'http://127.0.0.1:8001', changeOrigin: true, rewrite: path => path.replace(/^\/speech/, '') }
};
export default defineConfig({
  plugins: [react()],
  server: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: true, hmr: false, proxy },
  preview: { host: '0.0.0.0', port: 5173, strictPort: true, allowedHosts: true, proxy }
});
