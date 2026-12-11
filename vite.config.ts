import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// The console is a local, read-only door: serve on loopback only, never on the network.
// In dev, /v1 and /_console.json go to the local proxy (`pnpm dev:proxy`, 127.0.0.1:5175), which adds the token.
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1', port: 5174, strictPort: true,
    proxy: { '/v1': { target: 'http://127.0.0.1:5175' }, '/_console.json': { target: 'http://127.0.0.1:5175' } },
  },
  preview: { host: '127.0.0.1', port: 5174, strictPort: true },
})
