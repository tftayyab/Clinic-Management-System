import {defineConfig} from 'vite';
import react from '@vitejs/plugin-react';
export default defineConfig({
  plugins:[react()],
  server:{
    host:'0.0.0.0',
    port:5173,
    // Colab assigns a dynamic proxy hostname. This is a development-only server.
    allowedHosts:true,
    // Colab's HTTPS proxy does not reliably support Vite's direct HMR WebSocket.
    // Disable HMR in the hosted notebook; reload the page after frontend edits.
    hmr:false,
    proxy:{
      '/api':'http://127.0.0.1:5000',
      '/speech':{target:'http://127.0.0.1:8001',changeOrigin:true,rewrite:p=>p.replace(/^\/speech/,'')}
    }
  }
});
