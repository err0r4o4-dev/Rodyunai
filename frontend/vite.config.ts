import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // The API allows only this port, so fail instead of moving to another one.
  server: { host: '127.0.0.1', port: 5176, strictPort: true },
  preview: { host: '127.0.0.1', port: 5176, strictPort: true },
  test: {
    environment: 'jsdom',
    setupFiles: './src/shared/test/setup.ts',
  },
})
