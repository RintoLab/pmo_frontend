import { execFileSync } from 'node:child_process'
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'

const script = fileURLToPath(new URL('./generate-runtime-config.mjs', import.meta.url))

describe('runtime resource link configuration', () => {
  it.each([
    [undefined, ['dev.example.com', 'stage.example.com']],
    ['', []],
    [' DEV.example.com, ,dev.example.com, preview.example.com ', ['dev.example.com', 'preview.example.com']],
  ])('loads the Nacos-style env file with shell overrides: %s', async (override, expected) => {
    const directory = await mkdtemp(join(tmpdir(), 'rinto-runtime-config-'))
    try {
      await mkdir(join(directory, 'public'))
      await writeFile(join(directory, '.env.production.local'),
        'RESOURCE_LINK_ALLOWED_HOSTS=dev.example.com,stage.example.com\n')
      const env = { ...process.env, API_TOKEN: '', API_BASE_URL: '/api/v1', SOCKET_URL: '/socket' }
      delete env.RESOURCE_LINK_ALLOWED_HOSTS
      if (override !== undefined) env.RESOURCE_LINK_ALLOWED_HOSTS = override
      execFileSync(process.execPath, [script, '--mode', 'production'], { cwd: directory, env })
      const context = {}
      runInNewContext(await readFile(join(directory, 'public/runtime-config.js'), 'utf8'), context)
      expect(context.__RINTO_CONFIG__.resourceLinkAllowedHosts).toEqual(expected)
      expect(context.__RINTO_CONFIG__.apiBaseUrl).toBe('/api/v1')
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
