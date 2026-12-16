// Run after pnpm build, against an empty disposable Compose instance of pmo_backend.
import assert from 'node:assert/strict'
import { chromium } from 'playwright-core'
import { preview } from 'vite'
import { sandboxRpc } from './sandbox-mcp.mjs'

const backend = process.env.MCP_TEST_BACKEND
const apiToken = process.env.MCP_TEST_WEB_BEARER
assert.equal(process.env.MCP_TEST_ISOLATED, 'yes', 'Confirm an empty disposable database')
assert.ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(backend) && apiToken, 'Set a loopback MCP_TEST_BACKEND and sandbox MCP_TEST_WEB_BEARER')
const path = '/api/v1/mcp-tokens'
const prompt = 'requirement-estimate', tool = 'planning-calibration', other = 'skill-prepare'
const promptKey = 'prompt:planning-estimate_requirement', otherKey = 'prompt:prepare_skill'
const planKeys = [promptKey, 'tool:' + tool]
const auth = { Authorization: 'Bearer ' + apiToken, 'Content-Type': 'application/json' }
const ids = []
async function management(method, suffix, body, status = 200) {
  const response = await fetch(backend + path + suffix, {
    method, headers: auth, body: body && JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(10000),
  })
  assert.equal(response.status, status, method + ' ' + suffix)
  if (status !== 204) return response.json()
}
async function check(token, keys) {
  const rpc = (method, params) => sandboxRpc(backend + '/mcp', token, method, params)
  const canEstimate = keys.includes(promptKey), canCalibrate = keys.includes('tool:' + tool)
  const prompts = (await rpc('prompts/list')).result.prompts.map(p => p.name)
  assert.equal(prompts.includes(prompt), canEstimate)
  assert.equal(prompts.includes(other), keys.includes(otherKey))
  const tools = (await rpc('tools/list')).result.tools.map(t => t.name)
  assert.equal(tools.includes(tool), canCalibrate)
  const guide = await rpc('prompts/get', { name: prompt })
  if (canEstimate) assert.match(guide.result.messages[0].content.text, /叶子需求基准估算/)
  else assert.ok(guide.error && !guide.result)
  const report = await rpc('tools/call', { name: tool, arguments: {} })
  if (canCalibrate) assert.equal(JSON.parse(report.result.content[0].text).overall.total, 0)
  else assert.ok(report.error && !report.result)
}

const server = await preview({ configFile: false, preview: { host: '127.0.0.1', port: 0, proxy: { '/api': backend } } })
const origin = `http://127.0.0.1:${server.httpServer.address().port}`
let browser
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
  const catalog = await management('GET','/catalog')
  const owner = catalog.actors.find(a => a.kind === 'human')
  assert.equal((await management('GET','')).tokens.length,0)
  const issue = async keys => {
    const result = await management('POST','',{ actor_id: owner.id, capability_keys: keys, catalog_version: catalog.catalog_version },201)
    ids.push(result.credential.id)
    assert.deepEqual(result.credential.capability_keys.toSorted(),keys.toSorted())
    await check(result.token,keys)
    return result
  }
  // Exact API subsets stay independently enforceable, without fine-grained UI controls.
  const partial = await issue([otherKey,promptKey])
  await issue([otherKey,'tool:' + tool])
  await issue([otherKey])
  await issue([otherKey,...planKeys])
  await page.goto(origin + '/settings/mcp-tokens')
  const id = partial.credential.id
  const dialog = page.getByRole('dialog')
  const click = name => dialog.getByRole('button',{name,exact:true}).click()
  const edit = () => page.getByRole('listitem').filter({ has: page.getByText(id,{exact:true}) })
    .getByRole('button',{name:/^编辑/}).click()
  const plan = dialog.getByRole('switch',{name:'计划分析 · 读',exact:true})
  async function save(expected) {
    const patched = page.waitForResponse(r => r.url() === origin + path + '/' + id && r.request().method() === 'PATCH')
    await click('保存')
    await click('确认保存')
    const result = await patched
    assert.equal(result.status(),200)
    const payload = result.request().postDataJSON()
    assert.equal(payload.intent,'replace')
    assert.deepEqual(payload.capability_keys.toSorted(),expected.toSorted())
    await dialog.getByText('已核实',{exact:true}).waitFor()
    await click('关闭')
    const row = (await management('GET','')).tokens.find(t => t.id === id)
    assert.deepEqual(row.capability_keys.toSorted(),expected.toSorted())
    await check(partial.token,expected)
    await page.reload()
  }
  await edit()
  assert.equal(await plan.getAttribute('aria-checked'),'true')
  await plan.click()
  await plan.click()
  assert.ok(await dialog.getByRole('button',{name:'保存',exact:true}).isDisabled())
  await dialog.getByRole('switch',{name:'标签 · 读',exact:true}).click()
  const retained = [otherKey,'tool:label-list']
  await save([...retained,promptKey])
  await edit()
  await plan.click()
  await save(retained)
  await edit()
  await plan.click()
  await save([...retained,...planKeys])
  console.log('PASS exact API subsets, reversible partial grants, whole planning cell and MCP enforcement')
} finally {
  try {
    for (const id of ids) await management('DELETE','/' + id,null,204)
  } finally {
    await browser?.close()
    await server.close()
  }
}
