import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tidewave from 'tidewave/vite-plugin'
import path from 'node:path'
import type { ViteUserConfig } from 'vitest/config'

export default defineConfig(async ({ command, mode, isPreview }): Promise<ViteUserConfig> => {
  const pairing = process.env.PMO_DEV_PAIRING === '1'
  const env = pairing ? process.env : loadEnv(mode, process.cwd(), '')
  const selectedTarget = env.API_PROXY_TARGET
  if (pairing && (!selectedTarget || !/^http:\/\/api-[a-z0-9](?:[a-z0-9-]{0,57}[a-z0-9])?:4000$/.test(selectedTarget))) {
    throw new Error('Compose pairing requires API_PROXY_TARGET=http://api-<backend-instance>:4000')
  }
  const apiProxyTarget = selectedTarget ?? 'http://localhost:4000'
  // AINotation is a local development integration, not a pairing dependency.
  const annotationPlugin = !pairing && command === 'serve' && !isPreview && mode !== 'test'
    ? (await import('@ainotation/vite')).ainotation({ name: 'rinto-pmo' })
    : undefined
  const tidewaveAllowedOrigins = env.TIDEWAVE_ALLOWED_ORIGINS?.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean)

  return {
    envDir: pairing ? false : undefined,
    plugins: [
      react(),
      annotationPlugin,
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
      allowedHosts: pairing ? undefined : true,
      cors: pairing ? undefined : true,
      proxy: {
        [pairing ? '^/api(?:/|\\?|$)' : '/api']: {
          target: apiProxyTarget,
          changeOrigin: true,
        },
        // PMO Phoenix socket, including Multica chat subscriptions.
        [pairing ? '^/socket(?:/|\\?|$)' : '/socket']: {
          target: apiProxyTarget,
          changeOrigin: true,
          ws: true,
        },
      },
    },
  }
})
