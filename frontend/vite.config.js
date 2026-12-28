import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  server: { strictPort: true }, // the server accepts requests only from the addresses in CORS_ORIGINS, so another port must be a choice
  envDir: '..', // one .env for the server and the interface; only VITE_* reaches the browser
})
