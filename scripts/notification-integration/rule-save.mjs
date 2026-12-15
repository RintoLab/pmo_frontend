import assert from 'node:assert/strict'

// Exercise the fixed Save button from the top of a long form. Playwright's
// isVisible alone also passes for alerts clipped by the dialog's scroll area.
export async function checkRuleSaveError({ page, dialog, shot }) {
  const name = dialog.getByRole('textbox', { name: '规则名称' })
  const save = dialog.getByRole('button', { name: '保存规则', exact: true })
  const body = dialog.locator('[data-slot="dialog-body"]')
  const original = await name.inputValue()
  const draft = '沙'.repeat(86) // 258 UTF-8 bytes: a definite rejection, not an unknown write.
  for (const viewport of [{ width: 1440, height: 1000 }, { width: 390, height: 844 }]) {
    await page.setViewportSize(viewport)
    await name.fill(draft)
    assert(await body.evaluate(el => el.scrollTop === 0 && el.scrollHeight > el.clientHeight))
    const result = page.waitForResponse(r => r.request().method() === 'PUT' && r.url().includes('/notifications/rules/'))
    await save.click()
    assert.equal((await result).status(), 422)
    const alert = dialog.getByRole('alert').filter({ hasText: 'invalid_fields' })
    await alert.waitFor()
    assert.match(await alert.textContent(), /保存失败.*请检查.*重试/)
    assert.equal(await name.inputValue(), draft)
    assert.equal(await body.evaluate(el => el.scrollTop), 0)
    for (const control of [alert, save]) {
      const ratio = await control.evaluate(el => new Promise(resolve => {
        const observer = new IntersectionObserver(([entry]) => {
          observer.disconnect()
          resolve(entry.intersectionRatio)
        })
        observer.observe(el)
      }))
      assert(ratio >= 0.999, `${viewport.width}px HTTP 422: ${control} visible fraction ${ratio}`)
    }
    await shot(`agent-save-422-${viewport.width}`)
    await name.fill(original)
    await alert.waitFor({ state: 'detached' })
  }
  await page.setViewportSize({ width: 1440, height: 1000 })
}
