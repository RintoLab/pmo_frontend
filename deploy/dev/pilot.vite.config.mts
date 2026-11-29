import { fileURLToPath } from 'node:url'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// Used for either selected Git ref, including main without the pilot files.
// Do not load that ref's local dev-tool plugins or dotenv settings.
const target = process.env.API_PROXY_TARGET
if (!target || !/^http:\/\/api-[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?:4000$/.test(target)) {
  throw new Error('Pilot requires an explicit container API_PROXY_TARGET from a backend binding')
}

export default defineConfig({
  envDir: false,
  plugins: [
    {
      name: 'pmo-pilot-no-tidewave',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const pathname = new URL(req.url ?? '/', 'http://pilot.local').pathname
          if (pathname === '/tidewave' || pathname.startsWith('/tidewave/')) {
            res.statusCode = 404
            res.end()
          } else {
            next()
          }
        })
      },
    },
    react(),
    tailwindcss(),
  ],
  resolve: { alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) } },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
    // Lab preview is loopback only; do not attach this service to shared ingress.
    proxy: {
      '^/api(?:/|\\?|$)': { target, changeOrigin: true },
      '^/socket(?:/|\\?|$)': { target, changeOrigin: true, ws: true },
    },
  },
})
