// Run from pmo_frontend against a disposable backend only:
// start pgvector/pgvector:pg17, prepare a pmo_backend dev env (database, a test-only
// RINTO_TOKEN, local placeholder storage), run `mix ecto.create`, `mix ecto.migrate`,
// `mix rinto.actors.setup_human`, then seed from pmo_backend with
// `mix run <pmo_frontend>/scripts/fixtures/document-review-live-seed.exs`.
// Export RINTO185_ISOLATED_DB=yes, point RINTO185_FIXTURE at the seed file, and start
// the isolated Phoenix instance at a loopback address (RINTO185_BACKEND). Optional:
// CHROME_PATH, RINTO185_SCREENSHOTS, RINTO185_RESET_CACHE. Never use shared or
// production instances.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const backend = new URL(process.env.RINTO185_BACKEND ?? 'http://127.0.0.1:4185')
assert.equal(backend.hostname, '127.0.0.1', 'Use a disposable loopback backend')
assert.equal(process.env.RINTO185_ISOLATED_DB, 'yes')
const webToken = process.env.RINTO_TOKEN
assert.ok(webToken)
const { owner_id, agents: [jia, yi] } = JSON.parse(await readFile(process.env.RINTO185_FIXTURE, 'utf8'))
const screenshotDir = process.env.RINTO185_SCREENSHOTS
const errors = []
const dateProtocol = '2026-07-28'
const body = '服务日志保留 7 天，到期自动清理。'
const after = '服务日志保留 60 天，到期自动清理。\n\n- 前 7 天支持在线检索。\n- 之后转入冷存储，第 60 天清理。'
const alternative = '服务日志保留 90 天，到期自动清理。'

async function rest(method, path, input, expected = 200) {
  const result = await fetch(new URL(`/api/v1${path}`, backend), {
    method, headers: { Authorization: `Bearer ${webToken}`, 'Content-Type': 'application/json' },
    body: input && JSON.stringify(input),
  })
  const json = await result.json()
  assert.equal(result.status, expected, `${method} ${path} ${JSON.stringify(json)}`)
  return json
}
let rpcID = 0
async function mcp(agent, name, args, allowError = false) {
  const response = await fetch(new URL('/mcp', backend), {
    method: 'POST', headers: {
      Authorization: `Bearer ${agent.token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream',
      'mcp-protocol-version': dateProtocol, 'mcp-method': 'tools/call', 'mcp-name': name,
    },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++rpcID, method: 'tools/call', params: {
      name, arguments: args, _meta: {
        'io.modelcontextprotocol/protocolVersion': dateProtocol,
        'io.modelcontextprotocol/clientCapabilities': {},
      },
    } }),
  })
  const raw = await response.text()
  assert.equal(response.status, 200, raw)
  const payload = JSON.parse(raw.startsWith('{') ? raw : raw.split('\n').find(line => line.startsWith('data: {')).slice(6))
  if (allowError && payload.result?.isError) return { error: payload.result.content[0].text }
  assert.ok(payload.result && !payload.result.isError, raw)
  const text = payload.result.content[0].text
  return text.startsWith('{') ? JSON.parse(text) : text
}

const server = await createServer({
  configFile: false,
  cacheDir: 'node_modules/.vite-document-review-live',
  plugins: [react(), tailwindcss(), { name: 'isolated-review-config', configureServer(vite) {
    vite.middlewares.use('/config.json', (_, res) => {
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify({ resourceLinkAllowedHosts: [], apiToken: webToken }))
    })
  } }],
  resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0, proxy: { '/api': backend.origin } },
})
let browser
try {
  await server.listen()
  if (screenshotDir) await mkdir(screenshotDir, { recursive: true })
  const { data: doc } = await rest('POST', '/documents', { actor_id: owner_id, kind: 'general', title: '日志管理规范' }, 201)
  const path = `/documents/${doc.id}`
  let previous = null
  const blockOps = [
    '服务日志的收集、保留与清理要求。', '## 收集范围', '记录服务请求与异常事件，敏感字段应在写入前脱敏。',
    '## 保留期限', body, '归档日志单独存放，访问权限由运维负责人定期复核。', '## 清理记录', '每次清理应记录执行时间、结果和失败原因。',
  ].map(content => {
    const id = randomUUID()
    const op = { op: 'insert_after', block_id: id, after_block_id: previous, content }
    previous = id
    return op
  })
  await rest('PUT', `${path}/content`, { base_revision_id: doc.latest_revision.id, block_ops: blockOps }, 201)
  const { data: initial } = await rest('GET', `${path}/content`)
  const v1 = initial.revision_id
  const block = initial.blocks.find(b => b.content === body).block_id
  const archive = initial.blocks.find(b => b.content.startsWith('归档日志')).block_id
  await rest('POST', `${path}/formalize`, {})
  const save = (agent, title, block_ops, extra = {}) => mcp(agent, 'document-update_content', {
    document_id: doc.id, base_revision_id: v1, title, block_ops, ...extra,
  })
  assert.equal((await save(jia, '日志管理规范（正式）', [{ op: 'update', block_id: block, content: after }])).outcome, 'working_copy_saved')
  const inserted = '特殊业务保留策略单独记录。'
  await save(yi, undefined, [{ op: 'update', block_id: block, content: alternative },
    { op: 'insert_after', after_block_id: archive, block_id: randomUUID(), content: inserted }])
  const { data: initialChanges } = await rest('GET', `${path}/proposals`)
  const jiaChange = initialChanges.find(p => p.actor_id === jia.id && p.operation === 'update')
  const yiChange = initialChanges.find(p => p.actor_id === yi.id && p.operation === 'update')
  assert.ok(jiaChange.conflicting_proposal_ids.includes(yiChange.id))
  const historic = await mcp(jia, 'document-create_annotation', { document_id: doc.id, proposal_id: jiaChange.id,
    side: 'after', body: '保留 60 天提案的历史讨论。' })
  const historicalNoteId = historic.split(/\s+/)[0]
  const { data: historicalNote } = await rest('GET', `${path}/annotations/${historicalNoteId}`)
  assert.equal(historicalNote.proposal_id, jiaChange.id)
  // A new proposal from the same actor and block must not inherit the old thread.
  await save(jia, undefined, [{ op: 'update', block_id: block, content: after.replace('转入冷存储', '转入低频存储') }], { working_copy_version: 1 })
  await mcp(yi, 'document-create_annotation', { document_id: doc.id, revision_id: v1, block_id: block, body: '原文保留期依据？' })
  const { data: proposed } = await rest('GET', `${path}/proposals`)
  const fresh = proposed.find(p => p.actor_id === jia.id && p.operation === 'update')
  assert.notEqual(fresh.id, jiaChange.id)
  const selectedIds = proposed.filter(p => p.operation === 'title' || p.operation === 'insert').map(p => p.id).sort()

  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1,
    colorScheme: 'light', locale: 'zh-CN', reducedMotion: 'no-preference' })
  page.setDefaultTimeout(10_000)
  page.on('pageerror', error => errors.push(error.message))
  await page.routeWebSocket('**/socket/**', () => {})
  await page.addInitScript(() => { localStorage.setItem('pmo-locale', 'zh-CN'); localStorage.setItem('pmo-theme', 'parchment') })
  const url = (p) => new URL(p, server.resolvedUrls.local[0]).href
  const screenshot = async (name) => {
    if (screenshotDir) await page.screenshot({ path: join(screenshotDir, `${name}.png`), animations: 'disabled' })
  }
  await page.goto(url(path))
  const editedBlock = page.locator(`[data-block-id="${block}"]`)
  const jiaPreview = editedBlock.getByRole('button', { name: '预览 甲 的改动' })
  const yiPreview = editedBlock.getByRole('button', { name: '预览 乙 的改动' })
  await editedBlock.getByText(body, { exact: true }).waitFor()
  await jiaPreview.waitFor()
  assert.equal(await editedBlock.locator('ins, del').count(), 0)
  assert.equal(await page.getByRole('complementary', { name: /批注/ }).count(), 0)
  await screenshot('RINTO-185-original-desktop')
  const gap = await yiPreview.evaluate(el => el.getBoundingClientRect().x - el.previousElementSibling.getBoundingClientRect().x)
  assert.ok(gap < 28, `Avatar stack should overlap (${gap})`)
  await jiaPreview.hover()
  await page.waitForFunction(el => el.getBoundingClientRect().x - el.previousElementSibling.getBoundingClientRect().x > 28, await yiPreview.elementHandle())
  await jiaPreview.press('Enter')
  await editedBlock.locator('ins').getByText('60', { exact: true }).waitFor()
  assert.equal(await editedBlock.locator('del').textContent(), '7')
  assert.equal(await editedBlock.locator('li ins').count(), 2)
  assert.equal(await page.locator(`[data-block-id="${archive}"] ins`).count(), 0)
  await screenshot('RINTO-185-inline-diff-desktop')
  await page.mouse.move(530, 60)
  await yiPreview.press('Space')
  await editedBlock.locator('ins').getByText('90', { exact: true }).waitFor()
  await yiPreview.press('Escape')
  await editedBlock.getByText(body, { exact: true }).waitFor()
  assert.equal(await yiPreview.getAttribute('aria-pressed'), 'false')

  await editedBlock.getByRole('button', { name: /查看本段的/ }).click()
  await page.getByText('原文保留期依据？', { exact: true }).waitFor()
  const history = page.getByText(/历史讨论（1）/)
  await history.click()
  const oldThread = page.locator(`#annotation-${historicalNoteId}`)
  await oldThread.click()
  await page.getByRole('link', { name: '查看原提案快照' }).waitFor()
  await jiaPreview.press('Enter')
  await editedBlock.getByRole('button', { name: '讨论这条改动', exact: true }).click()
  await page.getByRole('combobox', { name: '批注对象' }).selectOption('after')
  await page.getByRole('textbox', { name: '写下你的意见…', exact: true }).fill('Web 针对当前提案改后侧的批注。')
  await page.getByRole('button', { name: '提交批注', exact: true }).click()
  await page.locator('article[id^="annotation-"]').getByText('Web 针对当前提案改后侧的批注。', { exact: true }).waitFor()
  const { data: proposalNotes } = await rest('GET', `${path}/annotations`)
  const newThread = proposalNotes.find(note => note.content.startsWith('Web 针对'))
  assert.equal(newThread.proposal_id, fresh.id)
  assert.equal(newThread.side, 'after')
  await mcp(yi, 'document-reply_annotation', { document_id: doc.id, annotation_id: newThread.id, body: 'MCP 回复 Web 的线程。' })
  await page.reload()
  await editedBlock.getByRole('button', { name: /查看本段的/ }).click()
  await page.getByText('MCP 回复 Web 的线程。', { exact: true }).waitFor()
  await page.getByRole('button', { name: '全文讨论', exact: true }).click()
  await page.getByRole('button', { name: '批注当前版本', exact: true }).click()
  await page.getByRole('complementary', { name: /批注/ }).getByRole('textbox').fill('Web 版全文批注（无提案锚点）。')
  await page.getByRole('button', { name: '提交批注', exact: true }).click()
  await page.locator('article[id^="annotation-"]').getByText('Web 版全文批注（无提案锚点）。', { exact: true }).waitFor()
  const { data: discussions } = await rest('GET', `${path}/annotations`)
  assert.ok(discussions.some(a => a.content.startsWith('Web 版全文批注') && a.revision_id === v1 && !a.proposal_id && !a.block_id))

  await page.goto(url(`${path}/review`))
  const review = page.getByRole('region', { name: '审阅并发布' })
  const checkboxes = review.getByRole('checkbox')
  await checkboxes.first().waitFor()
  assert.deepEqual(await checkboxes.evaluateAll(inputs => inputs.map(el => el.checked)), [false, false, false, false])
  await review.getByRole('checkbox', { name: /^甲 · 改写段落/ }).check()
  await review.getByRole('checkbox', { name: /^乙 · 改写段落/ }).check()
  assert.ok(await page.getByRole('button', { name: '发布所选（2）' }).isDisabled())
  await review.getByRole('checkbox', { name: /改写段落/ }).nth(0).uncheck()
  await review.getByRole('checkbox', { name: /改写段落/ }).nth(1).uncheck()
  await review.getByRole('checkbox', { name: '甲 · 标题改动' }).check()
  await review.getByRole('checkbox', { name: /乙 · 在段落后新增/ }).check()
  await screenshot('RINTO-185-selected-publication')
  const commitRequest = page.waitForRequest(req => req.url().endsWith(`${path}/commit`) && req.method() === 'POST')
  const commitResult = page.waitForResponse(res => res.url().endsWith(`${path}/commit`))
  await page.getByRole('button', { name: '发布所选（2）' }).click()
  const sent = (await commitRequest).postDataJSON()
  assert.deepEqual({ ...sent, proposal_ids: [...sent.proposal_ids].sort() }, { base_revision_id: v1, proposal_ids: selectedIds })
  const commitResponse = await commitResult
  assert.equal(commitResponse.status(), 201)
  await page.getByRole('button', { name: '发布所选（0）' }).waitFor()
  const { data: head } = await rest('GET', `${path}/content`)
  assert.equal(head.parent_id, v1)
  assert.ok(head.markdown.includes(inserted) && head.markdown.includes(body))
  await page.goto(url(`${path}?revision=${head.revision_id}`))
  await page.getByRole('button', { name: '与上一版比较', exact: true }).click()
  await page.getByRole('region', { name: '与上一版的差异', exact: true }).getByText(inserted, { exact: true }).waitFor()

  const myCopies = (await rest('GET', `${path}/content?working_copy=true`)).data.working_copies
  assert.equal(myCopies.length, 2)
  assert.ok(myCopies.every(copy => copy.base_revision_id === head.revision_id && copy.markdown.includes(inserted)))

  if (process.env.RINTO185_RESET_CACHE) execFileSync(process.env.RINTO185_RESET_CACHE, [], { stdio: 'inherit' })
  await page.goto(url(`${path}/proposals/${jiaChange.id}`))
  await page.getByText('固定提案快照', { exact: false }).waitFor()
  await page.locator('li ins').filter({ hasText: '之后转入冷存储' }).waitFor()
  await page.goto(url(`${path}/proposals/${process.env.RINTO185_RESET_CACHE ? yiChange.id : randomUUID()}`))
  await page.getByText(/这条未固定的提案已失效/).waitFor()

  await page.setViewportSize({ width: 390, height: 844 })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.goto(url(path))
  await jiaPreview.press('Enter')
  assert.equal(await jiaPreview.evaluate(el => getComputedStyle(el).transitionDuration), '0s')
  assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), 390)
  await screenshot('RINTO-185-inline-diff-mobile-reduced-motion')
  await jiaPreview.press('Space')
  await editedBlock.getByText(body, { exact: true }).waitFor()

  // A working copy edit after the owner checked its previous proposal UUID.
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(url(`${path}/review`))
  await review.getByRole('checkbox', { name: /^甲 · 改写段落/ }).check()
  const jiaCopy = myCopies.find(copy => copy.actor_id === jia.id)
  await mcp(jia, 'document-update_content', { document_id: doc.id, base_revision_id: head.revision_id,
    working_copy_version: jiaCopy.version, block_ops: [{ op: 'update', block_id: block, content: '服务日志保留 75 天。' }] })
  const staleCommit = page.waitForResponse(res => res.url().endsWith(`${path}/commit`))
  await page.getByRole('button', { name: '发布所选（1）' }).click()
  assert.equal((await staleCommit).status(), 409)
  await page.getByRole('alert').getByText(/原选择已清除/).waitFor()
  assert.ok(await page.getByRole('button', { name: '发布所选（0）' }).isDisabled())
  assert.equal((await rest('GET', `${path}/content`)).data.revision_id, head.revision_id)

  // Web edits a formal title and saves it without publishing it.
  await page.goto(url(path))
  await page.getByRole('button', { name: '编辑正文', exact: true }).click()
  await page.getByRole('textbox', { name: '文档标题', exact: true }).fill('人工工作稿标题')
  await page.getByRole('button', { name: '保存工作稿', exact: true }).click()
  await page.getByRole('heading', { name: '日志管理规范（正式）', exact: true }).waitFor()
  assert.equal((await rest('GET', `${path}/content?working_copy=true&actor_id=me`)).data.working_copies[0].title, '人工工作稿标题')

  // The owner's working-copy update cannot carry forward after publishing an
  // agent's deletion. The editor must keep the original difference readable
  // and send only the IDs the owner explicitly marks as handled.
  const { data: pendingDoc } = await rest('POST', '/documents', { kind: 'general', title: '未定位改动验证' }, 201)
  const pendingPath = `/documents/${pendingDoc.id}`
  const removedId = randomUUID()
  const keptId = randomUUID()
  const oldContent = '原文：归档保存七天。'
  const unpublished = '未发改动：归档保存三十天。'
  const retained = '保留的相邻段落。'
  const { data: pendingBase } = await rest('PUT', `${pendingPath}/content`, {
    base_revision_id: pendingDoc.latest_revision.id,
    block_ops: [
      { op: 'insert_after', block_id: removedId, after_block_id: null, content: oldContent },
      { op: 'insert_after', block_id: keptId, after_block_id: removedId, content: retained },
    ],
  }, 201)
  const pendingBaseId = pendingBase.revision.id
  await rest('POST', `${pendingPath}/formalize`, {})
  await rest('PUT', `${pendingPath}/content`, { base_revision_id: pendingBaseId, working_copy_version: 0,
    block_ops: [{ op: 'update', block_id: removedId, content: unpublished }] })
  await mcp(yi, 'document-update_content', { document_id: pendingDoc.id, base_revision_id: pendingBaseId,
    block_ops: [{ op: 'delete', block_id: removedId }] })
  await page.goto(url(`${pendingPath}/review`))
  await review.getByRole('checkbox', { name: /^乙 · 删除段落/ }).check()
  const deletionCommit = page.waitForResponse(res => res.url().endsWith(`${pendingPath}/commit`))
  await page.getByRole('button', { name: '发布所选（1）' }).click()
  const deletionResult = await deletionCommit
  assert.equal(deletionResult.status(), 201)
  const { data: deletionRevision } = await deletionResult.json()
  const readOwnerCopy = async () => (await rest('GET', `${pendingPath}/content?working_copy=true&actor_id=me`)).data.working_copies[0]
  const pendingCopy = await readOwnerCopy()
  assert.equal(pendingCopy.base_revision_id, deletionRevision.id)
  assert.deepEqual(pendingCopy.blocks.map(b => b.block_id), [keptId])
  assert.equal(pendingCopy.pending.length, 1)
  const [pendingItem] = pendingCopy.pending
  assert.ok(pendingItem.id)
  assert.equal(pendingItem.base_revision_id, pendingBaseId)
  assert.equal(pendingItem.block_id, removedId)
  assert.equal(pendingItem.operation, 'update')
  assert.equal(pendingItem.before, oldContent)
  assert.equal(pendingItem.after, unpublished)

  await page.goto(url(pendingPath))
  const openEditor = page.getByRole('button', { name: '编辑正文', exact: true })
  await openEditor.click()
  const pendingGroup = page.getByRole('group', { name: '未定位的改动', exact: true })
  await pendingGroup.getByText(`${oldContent} → ${unpublished}`, { exact: true }).waitFor()
  const keepEditing = page.locator(`#edit-${keptId}`)
  assert.equal(await keepEditing.inputValue(), retained)
  assert.ok(await keepEditing.isEditable())
  const resolvePending = pendingGroup.getByRole('checkbox', { name: /^标记为已处理/ })
  const savePending = page.getByRole('button', { name: '保存工作稿', exact: true })
  assert.equal(await resolvePending.isChecked(), false)
  assert.ok(await savePending.isDisabled())
  await screenshot('RINTO-185-pending-working-copy')
  await resolvePending.check()
  const resolveResponse = page.waitForResponse(res => res.url().endsWith(`${pendingPath}/content`) && res.request().method() === 'PUT')
  await savePending.click()
  const resolved = await resolveResponse
  assert.deepEqual(resolved.request().postDataJSON(), {
    base_revision_id: deletionRevision.id,
    working_copy_version: pendingCopy.version,
    block_ops: [],
    resolve_pending_ids: [pendingItem.id],
  })
  assert.equal(resolved.status(), 200)
  const { data: resolvedContent } = await resolved.json()
  assert.equal(resolvedContent.outcome, 'working_copy_saved')
  assert.deepEqual(resolvedContent.working_copy.pending, [])
  assert.deepEqual((await readOwnerCopy()).pending, [])
  await openEditor.click()
  await keepEditing.waitFor()
  assert.equal(await pendingGroup.count(), 0)

  // Draft: two differently authorized agents write against one base, while the
  // Web keeps an unsaved input from that same base. Exactly one agent wins.
  const { data: draft } = await rest('POST', '/documents', { kind: 'rfc', title: '草稿竞争验证' }, 201)
  const draftPath = `/documents/${draft.id}`
  await page.goto(url(draftPath))
  await page.getByRole('button', { name: '编辑正文', exact: true }).click()
  const draftTitle = page.getByRole('textbox', { name: '文档标题', exact: true })
  await draftTitle.fill('不能丢失的本地编辑')
  const outcomes = await Promise.all([jia, yi].map(agent => mcp(agent, 'document-update_content', {
    document_id: draft.id, base_revision_id: draft.latest_revision.id, title: `草稿胜出者 ${agent.name}`,
  }, true)))
  assert.equal(outcomes.filter(outcome => outcome.outcome === 'published').length, 1)
  assert.equal(outcomes.filter(outcome => outcome.error).length, 1)
  const staleEdit = page.waitForResponse(res => res.url().endsWith(`${draftPath}/content`) && res.request().method() === 'PUT')
  await page.getByRole('button', { name: '发布新版本', exact: true }).click()
  assert.equal((await staleEdit).status(), 409)
  assert.equal(await draftTitle.inputValue(), '不能丢失的本地编辑')
  assert.ok(await page.getByRole('button', { name: '发布新版本', exact: true }).isDisabled())
  await page.getByRole('button', { name: '刷新', exact: true }).click()
  await page.getByRole('button', { name: '确认丢弃本地输入并重读', exact: true }).click()
  await page.waitForFunction(() => document.querySelector('input[required]')?.value.startsWith('草稿胜出者'))
  await draftTitle.fill('人工重读后发布')
  await page.getByRole('button', { name: '发布新版本', exact: true }).click()
  await page.getByRole('heading', { name: '人工重读后发布', exact: true }).waitFor()

  assert.deepEqual(errors, [])
  console.log('Live document review passed: real MCP editors/threads, Web notes and mixed publication, working-copy carry-forward and explicit pending resolution, immutable reference/cache expiry, stale selections, draft race/stale edit, keyboard and reduced motion.')
} finally {
  await browser?.close()
  await server.close()
}
