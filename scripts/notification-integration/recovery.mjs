// Two clients against the same Phoenix endpoint. Do not intercept management requests.
import assert from 'node:assert/strict'

export async function checkRecovery({ page, other, backend, shot, width, a, b, target, rule }) {
  const t = (zh, en) => width === 320 ? en : zh
  const api = backend + '/api/v1/notifications'
  const sources = api + '/inbound-webhooks'
  const method = rule ? 'PUT' : 'POST'
  const tag = `recover-${method}-${width}`
  const editor = page.getByRole('dialog', { name: /^(新建规则|编辑规则|New rule|Edit rule)$/ })
  const button = name => page.getByRole('button', { name, exact: true })
  const save = button(t('保存规则', 'Save rule'))
  const confirm = button(t('确认移除并保存', 'Remove and save'))
  const name = editor.getByRole('textbox', { name: t('规则名称', 'Rule name') })
  const scope = label => editor.getByRole('checkbox', { name: label, exact: true })
  const event = (label, pattern) => editor.getByRole('group', { name: label, exact: true })
    .getByRole('checkbox', { name: pattern })
  const completed = label => event(label, /gitea.workflow_run.completed/)
  const agent = label => event(label, /agent.notification/)
  const output = editor.getByRole('checkbox', { name: /Build/ })
  const preview = editor.locator('[aria-live="polite"]').filter({ hasText: t('转发预览', 'Routing preview') })
  const counts = async (groups, events) => {
    for (const [step, n] of [['sources', groups], ['inputs', events], ['outputs', 1]]) {
      const block = editor.locator('#' + step)
      await block.getByText(t(`已选 ${n} 项`, `${n} selected`), { exact: true }).waitFor()
      assert.equal(await block.getByRole('checkbox', { checked: true }).count(), n)
    }
  }
  const writes = []
  const write = req => ['PUT', 'POST'].includes(req.method()) && req.url().includes('/notifications/rules')
  page.on('request', req => {
    if (write(req)) writes.push(req.postDataJSON())
  })
  const submit = async status => {
    const result = page.waitForResponse(r => write(r.request()))
    await save.press('Enter')
    if (rule) await confirm.press('Enter')
    const response = await result
    assert.equal(response.request().method(), method)
    assert(response.url().endsWith('/notifications/rules' + (rule ? '/' + rule : '')))
    assert.equal(response.status(), status)
    return response.json()
  }

  const edit = label => button(t('编辑规则', 'Edit rule') + ' · ' + label)
  const create = button(t('新建规则', 'New rule'))
  await (rule ? edit('Mixed') : create).click()
  await name.fill(tag)
  await scope('A').check()
  await completed('A').check()
  if (!rule) await output.check()
  assert.equal((await other.delete(sources + '/' + a)).status(), 204)
  const replacement = await other.post(sources, { data: { name: 'A' } })
  assert.equal(replacement.status(), 201)
  const { id: next } = await replacement.json()
  assert.notEqual(next, a)
  assert.equal((await submit(422)).error.code, 'invalid_fields')
  const expired = editor.getByRole('checkbox', { name: new RegExp(a) })
  await expired.and(page.locator(':focus')).waitFor()
  assert(await expired.isChecked())
  assert(!(await scope('A').isChecked()))
  assert.equal(await name.inputValue(), tag)
  assert(await output.isChecked())
  if (rule) {
    const { rules } = await (await other.get(api + '/rules')).json()
    const [original] = rules
    assert.equal(original.id, rule)
    assert.equal(original.name, 'Mixed')
    assert.deepEqual(original.retired_inputs, [{ source_id: null, type: 'gitea.workflow_run.completed' }])
  }
  await counts(rule ? 2 : 1, rule ? 2 : 1)
  assert.equal(await editor.evaluate(el => el.scrollWidth <= el.clientWidth), true)
  await shot(tag + '-rejected')

  // Keep the draft on cancellation. Selecting a new source cannot silently
  // remove the lost scope or authorize a write while it is still selected.
  page.once('dialog', d => d.dismiss())
  await page.keyboard.press('Escape')
  const chosen = rule ? 'A' : 'B'
  const choice = rule ? agent(chosen) : completed(chosen)
  const removeExpired = async () => {
    await expired.press('Space')
    await expired.waitFor({ state: 'detached' })
  }
  if (width === 390) {
    await removeExpired()
    await counts(0, 0)
  }
  await scope(chosen).check()
  await choice.check()
  if (width !== 390) {
    await counts(rule ? 3 : 2, rule ? 3 : 2)
    await save.press('Enter')
    await expired.and(page.locator(':focus')).waitFor()
    assert.equal(writes.length, 1)
    assert.match(await preview.innerText(), /—/)
    await removeExpired()
  }
  await counts(rule ? 2 : 1, rule ? 2 : 1)
  assert(await choice.isChecked())
  if (rule) {
    assert(!(await completed(chosen).isChecked()))
    assert(await completed('B').isChecked())
  }
  assert.match(await preview.innerText(), /Build/)
  assert.match(await preview.innerText(), rule ? /Multica/ : /Gitea/)
  assert(!(await preview.innerText()).includes(a))
  if (rule) {
    await save.press('Enter')
    await button(t('返回编辑', 'Back to editing')).click()
    assert.equal(writes.length, 1)
    await shot(tag + '-corrected')
  }
  const saved = await submit(rule ? 200 : 201)
  assert.equal(writes.length, 2)
  const retained = rule ? [{ source_id: b, type: 'gitea.workflow_run.completed' }] : []
  const expected = inputs => ({ name: tag, enabled: true, target_ids: [target], inputs: [...retained, ...inputs] })
  assert.deepEqual(writes[0], expected([{ source_id: a, type: 'gitea.workflow_run.completed' }]))
  assert.deepEqual(writes[1], expected([{ source_id: rule ? next : b, type: rule ? 'agent.notification' : 'gitea.workflow_run.completed' }]))
  assert.deepEqual(saved.retired_inputs, [])
  if (rule) assert.equal(saved.id, rule)
  await editor.waitFor({ state: 'hidden' })
  const trigger = rule ? edit(tag) : create
  await trigger.and(page.locator(':focus')).waitFor()
  assert(await trigger.evaluate(el => el.matches(':focus-visible')))
  await shot(tag + '-saved-focus')
  await page.keyboard.press('Tab')
  if (rule) {
    assert(await page.getByRole('article', { name: tag }).evaluate(el => el.contains(document.activeElement)))
  } else {
    await page.getByRole('main').getByRole('searchbox').and(page.locator(':focus')).waitFor()
  }
  await page.reload()
  await edit(tag).click()
  await counts(rule ? 2 : 1, rule ? 2 : 1)
  assert(await choice.isChecked() && await output.isChecked())
  if (rule) assert(await completed('B').isChecked())
  else assert(!(await scope('A').isChecked()))
  await shot(tag + '-reopened')
  if (!rule && width === 1440) {
    // A separate 422 reload after deleting an unselected source must not
    // create a phantom selection or change the saved scope.
    assert.equal((await other.delete(sources + '/' + next)).status(), 204)
    await name.fill('沙'.repeat(86))
    const update = async status => {
      const result = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().endsWith('/rules/' + saved.id))
      await save.press('Enter')
      assert.equal((await result).status(), status)
    }
    await update(422)
    await scope('A').waitFor({ state: 'detached' })
    await counts(1, 1)
    assert(await choice.isChecked() && await output.isChecked())
    await name.fill(tag)
    await update(200)
    assert.deepEqual(writes.at(-1), writes[1])
    console.log('PASS unselected source: DELETE 204, invalid name PUT 422 → corrected PUT 200; selection unchanged')
  }
  console.log(`PASS ${tag}: DELETE 204, ${method} 422 → explicit correction → ${rule ? 200 : 201}; two writes, trigger focus and Tab, reopened`)
}
