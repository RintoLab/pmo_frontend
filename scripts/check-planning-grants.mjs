// Run after pnpm build, against an empty disposable Compose instance of pmo_backend.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const backend = process.env.MCP_TEST_BACKEND
const apiToken = process.env.MCP_TEST_WEB_BEARER
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(backend) && apiToken, 'Set a loopback MCP_TEST_BACKEND and sandbox MCP_TEST_WEB_BEARER')
const path = '/api/v1/mcp-tokens'
const prompt = 'planning-estimate_requirement', tool = 'planning-calibration', other = 'prepare_skill'
const states = [
  [`prompt:${other}`, `prompt:${prompt}`],
  [`prompt:${other}`, `prompt:${prompt}`, `tool:${tool}`],
  [`prompt:${other}`, `tool:${tool}`],
  [`prompt:${other}`, `prompt:${prompt}`, `tool:${tool}`],
  [`prompt:${other}`, `prompt:${prompt}`],
]
const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, proxy: { '/api': backend } } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
let browser, id
try {
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ locale: 'zh-CN' })
  page.setDefaultTimeout(8000)
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== origin) return route.abort()
    if (url.pathname === '/config.json') return route.fulfill({ json: { apiToken, resourceLinkAllowedHosts: [] } })
    return route.continue()
  })
  await page.goto(`${origin}/settings/mcp-tokens`)
  await page.getByText('尚无凭据', { exact: true }).waitFor()
  const dialog = page.getByRole('dialog')
  const box = name => dialog.getByRole('checkbox', { name, exact: true })
  await page.getByRole('button', { name: '签发 Token', exact: true }).click()
  await dialog.getByRole('group', { name: '本人', exact: true }).getByRole('radio').check()
  assert.ok(!await box(prompt).isChecked() && !await box(tool).isChecked())
  await box(prompt).check()
  await box(other).check()
  const issued = page.waitForResponse(r => r.url() === origin + path && r.request().method() === 'POST')
  await dialog.getByRole('button', { name: '签发 Token', exact: true }).click()
  const response = await issued
  assert.equal(response.status(), 201)
  const { credential, token } = await response.json()
  const rpc = (method, params) => sandboxRpc(`${backend}/mcp`, token, method, params)
  id = credential.id
  assert.deepEqual(credential.capability_keys.toSorted(), states[0].toSorted())
  await dialog.getByRole('button', { name: '关闭', exact: true }).click()

  for (const [index, keys] of states.entries()) {
    // Re-read the list from the server (not the previous dialog or PATCH response).
    await page.reload()
    const row = page.getByRole('listitem').filter({ has: page.getByText(id, { exact: true }) })
    await row.getByText(`已授予 ${keys.length} 项能力`, { exact: true }).click()
    for (const key of keys) await row.getByText(key, { exact: true }).waitFor()
    await page.getByRole('button', { name: `编辑 ${credential.actor.name} 的 Token 权限（${id}）` }).click()
    for (const [name, key] of [[prompt, `prompt:${prompt}`], [tool, `tool:${tool}`], [other, `prompt:${other}`]]) {
      assert.equal(await box(name).isChecked(), keys.includes(key))
    }
    const canEstimate = keys.includes(`prompt:${prompt}`), canCalibrate = keys.includes(`tool:${tool}`)
    assert.deepEqual((await rpc('prompts/list')).result.prompts.map(p => p.name).sort(), (canEstimate ? [other, prompt] : [other]).sort())
    assert.deepEqual((await rpc('tools/list')).result.tools.map(t => t.name), canCalibrate ? [tool] : [])
    const guide = await rpc('prompts/get', { name: prompt })
    if (canEstimate) assert.match(guide.result.messages[0].content.text, /叶子需求基准估算 · v1/)
    else assert.ok(guide.error && !guide.result)
    const report = await rpc('tools/call', { name: tool, arguments: {} })
    if (canCalibrate) assert.equal(JSON.parse(report.result.content[0].text).overall.total, 0)
    else assert.ok(report.error && !report.result)
    const save = dialog.getByRole('button', { name: '保存', exact: true })
    assert.ok(await save.isDisabled())
    const next = states[index + 1]
    if (!next) break
    for (const [name, key] of [[prompt, `prompt:${prompt}`], [tool, `tool:${tool}`]]) {
      await box(name).setChecked(next.includes(key))
    }
    const patched = page.waitForResponse(r => r.url() === `${origin}${path}/${id}` && r.request().method() === 'PATCH')
    await save.click()
    const result = await patched
    assert.equal(result.status(), 200)
    assert.deepEqual(result.request().postDataJSON().capability_keys.toSorted(), next.toSorted())
    await dialog.waitFor({ state: 'hidden' })
  }
  console.log('Planning grants: independent POST/PATCH, list reload, edit preselection and MCP enforcement passed (5 states).')
} finally {
  try {
    if (id) {
      const revoked = await fetch(`${backend}${path}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: { Authorization: `Bearer ${apiToken}` }, redirect: 'error' })
      assert.equal(revoked.status, 204)
    }
  } finally {
    await browser?.close()
    await new Promise(resolve => server.httpServer.close(resolve))
  }
}
