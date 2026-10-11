import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tidewave from 'tidewave/vite-plugin'
import path from 'node:path'
import { ainotation } from '@ainotation/vite';

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const apiProxyTarget = env.API_PROXY_TARGET ?? 'http://localhost:4000'
  const tidewaveAllowedOrigins = env.TIDEWAVE_ALLOWED_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return {
    plugins: [
      react(),
      ainotation({ name: 'rinto-pmo' }),
      tailwindcss(),
      tidewave({
        allowRemoteAccess: true,
        allowedOrigins: tidewaveAllowedOrigins?.length
          ? tidewaveAllowedOrigins
          : undefined,
      }),
    ],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, 'src'),
      },
    },
    test: {
      exclude: [
        '**/node_modules/**',
        '**/dist/**',
        '**/.worktrees/**',
        '**/.pnpm-store/**',
      ],
    },
    server: {
      host: '0.0.0.0',
      allowedHosts: true,
      cors: true,
      proxy: {
        '/api': {
          target: apiProxyTarget,
          changeOrigin: true,
        },
        // Pi Session Channel（Phoenix websocket）
        '/socket': {
          target: apiProxyTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
  }
})
