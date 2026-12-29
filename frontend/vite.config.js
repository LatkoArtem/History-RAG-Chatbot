import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig(({ mode }) => ({
  plugins: [react()],
  base: mode === 'pages' ? '/History-RAG-Chatbot/' : '/', // GitHub Pages serves the demo from this folder
  server: {
    strictPort: true, // the server accepts requests only from the addresses in CORS_ORIGINS, so another port must be a choice
    fs: { allow: ['..'] }, // the browser demo reads backend/
  },
  worker: { format: 'es' },
  resolve: { alias: { 'onnxruntime-web/webgpu': 'onnxruntime-web/wasm' } }, // the demo computes on the processor, and this file is half the size
  envDir: '..', // one .env for the server and the interface; only VITE_* reaches the browser
}))
