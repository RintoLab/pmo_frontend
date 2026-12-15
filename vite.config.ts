import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import tidewave from 'tidewave/vite-plugin'
import path from 'node:path'
import { existsSync } from 'node:fs'
import type { Connect } from 'vite'
import { configFromEnv } from './src/runtime-config.mjs'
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

  const browserConfigMiddleware: Connect.NextHandleFunction = (req, res, next) => {
    // Vite may already have rewritten req.url to /index.html for SPA fallback.
    const pathname = req.originalUrl?.split('?')[0]
    if (pathname !== '/config.json' && pathname !== '/runtime-config.js') return next()
    res.setHeader('Cache-Control', 'no-store')
    if (pathname === '/runtime-config.js') {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(configFromEnv(env)))
  }

  return {
    envPrefix: [], // No deployment environment belongs in the client bundle.
    envDir: pairing ? false : undefined,
    plugins: [
      {
        name: 'browser-runtime-config',
        // Run after Vite's own host/origin checks, before it serves the SPA fallback.
        configureServer(server) { return () => { server.middlewares.use(browserConfigMiddleware) } },
        configurePreviewServer(server) { return () => { server.middlewares.use(browserConfigMiddleware) } },
        configResolved(resolved) {
          const dir = isPreview ? resolved.build.outDir : resolved.publicDir
          if (dir && ['runtime-config.js', 'config.json'].some(p => existsSync(path.resolve(dir, p)))) {
            throw new Error('Move local browser config out of the static directory before serving or building.')
          }
        },
      },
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
          configure(proxy) {
            // Vite's default error listener logs req.url, including search terms.
            // Redact only on failure, after dispatch to the original destination.
            proxy.on('error', (_error, req) => {
              if (/^\/api\/v1\/(cases|habits\/[^/]+\/revisions\/[^/]+\/cases)([/?]|$)/.test(req.url ?? '')) {
                req.url = '/api/v1/cases/[redacted]'
              }
            })
          },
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
