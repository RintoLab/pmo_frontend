import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tidewave from 'tidewave/vite-plugin'
import path from 'node:path'

export default defineConfig({
  plugins: [react(), tidewave()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, 'src'),
    },
  },
  server: {
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
})
