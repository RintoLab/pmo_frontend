import assert from 'node:assert/strict'

// Synthetic credentials only. Drive native tab order and scrolling, not scrollTop assignments.
export async function checkTokenKeyboard({ page, dialog, open, shot, row, writes, reset }) {
  const initialSize = page.viewportSize()
  const press = key => page.keyboard.press(key)
  const body = dialog.locator('[data-slot=dialog-body]')
  const focused = async locator => {
    if (await locator.evaluate(el => el === document.activeElement)) return
    await page.waitForFunction(el => el === document.activeElement, await locator.elementHandle(), { timeout: 2000 })
  }
  const visibleFocus = async step => {
    const problem = await dialog.evaluate(root => {
      const el = document.activeElement
      if (!root.contains(el)) return 'escaped dialog'
      const rect = el.getBoundingClientRect()
      const card = root.getBoundingClientRect()
      if (card.top < 0 || card.bottom > innerHeight) return 'card outside viewport'
      const footer = el.closest('[data-slot=dialog-footer]')
      if (footer) {
        const style = getComputedStyle(el)
        const width = parseFloat(style.outlineWidth)
        if (!el.matches(':focus-visible') || style.outlineStyle !== 'solid' || width < 2 ||
          style.outlineColor === 'rgba(0, 0, 0, 0)') return 'missing keyboard outline'
        const bounds = footer.getBoundingClientRect()
        const space = Math.min(rect.left - bounds.left, bounds.right - rect.right,
          rect.top - bounds.top, bounds.bottom - rect.bottom)
        if (space < width + parseFloat(style.outlineOffset)) return 'clipped keyboard outline'
      }
      const content = root.querySelector('[data-slot=dialog-body]')
      const area = content.getBoundingClientRect()
      if (content.contains(el) && el !== content && (rect.top < area.top - 1 || rect.bottom > area.bottom + 1)) return 'clipped control'
      const center = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2)
      if (!el.contains(center)) return `covered ${el.tagName} by ${center?.className}`
      const header = el.closest('.grant-matrix')?.querySelector('.grant-head')
      if (header?.offsetHeight && rect.top < header.getBoundingClientRect().bottom + 2) return 'under sticky header'
      return null
    })
    assert.equal(problem, null, `${step}: ${problem}`)
  }
  const scroll = async (key, atEnd) => {
    await press(key)
    await page.waitForFunction(([el, end]) => end ? el.scrollTop + el.clientHeight >= el.scrollHeight - 1 : el.scrollTop === 0,
      [await body.elementHandle(), atEnd], { timeout: 2000 })
    await visibleFocus(key)
  }
  for (const locale of ['zh-CN','en-US']) {
    const zh = locale === 'zh-CN'
    const button = (name, root = dialog) => root.getByRole('button',{name,exact:true})
    const cancel = button(zh ? '取消' : 'Cancel')
    const single = button(zh ? '再次保存并补全本枚' : 'Save again and complete this credential')
    const batch = button(zh ? '补全所有 Agent 权限' : 'Complete all agent permissions',page)
    const edit = first => first.getByRole('button',{name:/^编辑|^Edit grants/}).click()
    const checkActions = async (step, action, back = cancel) => {
      await focused(back)
      await visibleFocus(step + ' cancel')
      await shot(`${locale}-${step}-cancel`)
      await press('Tab')
      await focused(action)
      await visibleFocus(step + ' confirm')
      await shot(`${locale}-${step}-confirm`)
      await press('Shift+Tab')
      await focused(back)
      await visibleFocus(step + ' back')
    }
    const inspectBody = async (step, start = cancel) => {
      await focused(start)
      for (let i = 0; i <= await body.locator('summary').count(); i++) await press('Shift+Tab')
      await focused(body)
      assert.ok(await body.evaluate(el => el.scrollHeight > el.clientHeight), step + ' must overflow')
      await scroll('Home',false)
      await press('PageDown')
      await page.waitForFunction(el => el.scrollTop > 0, await body.elementHandle(), {timeout:2000})
      await scroll('End',true)
      await shot(`${locale}-keyboard-${step}`)
      await scroll('Home',false)
      for (let i = 0; i <= await body.locator('summary').count(); i++) await press('Tab')
      await focused(start)
      await visibleFocus(step + ' footer')
    }
    await page.evaluate(locale => localStorage.setItem('pmo-locale',locale),locale)
    const rows = reset()
    await open()
    const first = row(rows[0].id)
    for (const [width,height] of [[667,375],[320,568]]) {
      await page.setViewportSize({ width,height })
      await first.getByRole('button',{ name:/^撤销|^Revoke/ }).click()
      await focused(cancel)
      await press('Tab')
      await focused(button(zh ? '撤销' : 'Revoke'))
      for (const key of ['End','PageDown','Home']) {
        await press(key)
        await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))))
        await visibleFocus('revoke ' + key)
        assert.equal(await dialog.evaluate(el => el.parentElement.scrollHeight - el.parentElement.clientHeight),0)
        if (key === 'End' && width === 667) await shot(locale + '-revoke-end')
      }
      await press('Shift+Tab')
      await inspectBody('revoke-' + width)
      if (width === 667) {
        const revoke = button(zh ? '撤销' : 'Revoke')
        await checkActions('revoke', revoke)
        await page.emulateMedia({ forcedColors: 'active' })
        await checkActions('revoke-forced', revoke)
        await page.emulateMedia({ forcedColors: 'none' })
      }
      await press('Escape')
      await dialog.waitFor({state:'hidden'})
      assert.equal(writes.length,0)
    }
    for (const [width,height] of [[621,375],[667,375],[1100,810]]) {
      await page.setViewportSize({width,height})
      await edit(first)
      await focused(body)
      await press('Tab')
      await focused(dialog.getByRole('searchbox'))
      const controls = body.locator('[role=switch],summary,input[type=checkbox]')
      const total = await controls.count()
      assert.equal(total,83) // 47 switches, 24 disclosures and 12 independent action controls
      for (const reverse of [false,true]) {
        for (let i = 0; i < total; i++) {
          await press(reverse ? 'Shift+Tab' : 'Tab')
          const target = controls.nth(reverse ? total - 1 - i : i)
          assert.ok(await target.evaluate(el => el === document.activeElement))
          await visibleFocus(`${locale} ${width} ${reverse ? 'back' : 'forward'} ${i}`)
          if (reverse && await target.evaluate(el => el.tagName === 'SUMMARY')) {
            if (width === 667 && i === 4) await shot(locale + '-reverse-summary')
            await press('Enter')
            await visibleFocus('expanded summary')
            await press('Enter')
          }
        }
        if (!reverse) { await press('Tab'); await focused(cancel) }
      }
      await press('Escape')
      await dialog.waitFor({state:'hidden'})
    }
    await page.setViewportSize({width:320,height:568})
    await edit(first)
    await single.click()
    await inspectBody('single')
    const complete = button(zh ? '确认补全' : 'Confirm completion')
    await checkActions('single', complete)
    await press('Escape')
    await focused(single)
    await dialog.getByRole('switch').nth(1).click()
    await button(zh ? '保存' : 'Save').click()
    await inspectBody('replace')
    await checkActions('replace', button(zh ? '确认保存' : 'Confirm changes'))
    await press('Escape')
    await press('Escape')
    const discard = button(zh ? '放弃更改' : 'Discard changes')
    await checkActions('discard', discard, button(zh ? '继续编辑' : 'Keep editing'))
    await discard.click()
    await batch.click()
    await inspectBody('batch')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await checkActions('batch-dark', complete)
    await page.emulateMedia({ forcedColors: 'active' })
    await checkActions('batch-forced', complete)
    await page.emulateMedia({ forcedColors: 'none' })
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    assert.equal(writes.length,0)
    await press('Tab')
    await press('Enter')
    await dialog.getByText(zh ? '结果未确认' : 'Unconfirmed',{exact:true}).waitFor()
    await inspectBody('results',button(zh ? '关闭' : 'Close'))
    assert.equal(writes.length,2)
    await press('Escape')

    // Pure link conversion is an independent special action with no target read prerequisites.
    const reference = zh ? '链接转换 · 特殊操作' : 'Link conversion · Special actions'
    const conversionCopy = zh
      ? /六类内部 URI 与稳定网页链接格式互转.*草稿本.*需求.*文档.*块.*批注.*提案.*不读标题.*不核验存在或归属.*目标读写权限/
      : /Convert internal URIs and stable web links across six types.*draft books.*requirements.*documents.*blocks.*annotations.*proposals.*without reading titles.*checking existence or ownership.*target read\/write access/
    const obsolete = zh
      ? /不支持需求或草稿本|地址权限不能替代|文档和块另需取正文/
      : /Requirements and draft books are not supported|URI grants cannot replace|Documents and blocks require the content tool/
    const retiredLabel = zh ? /原文档标签查询已移除：单篇绑定/ : /Retired document label queries: Direct labels/
    const retiredReference = zh
      ? /原引用解析已退役（tool:reference-resolve），不能授予链接转换/
      : /Retired reference resolution \(tool:reference-resolve\); does not grant link conversion/
    const sample = reset()[0]
    sample.capability_keys = ['tool:document-show','tool:link-convert']
    sample.retired_capability_keys = ['tool:document-list_labels','tool:reference-resolve']
    await open()
    await batch.click()
    const section = dialog.locator('section').filter({hasText:sample.id})
    await section.locator('summary').click()
    const sectionText = await section.innerText()
    assert.match(sectionText,conversionCopy)
    assert.doesNotMatch(sectionText,obsolete)
    assert.match(sectionText,retiredLabel)
    assert.match(sectionText,retiredReference)
    await press('Escape')
    await page.setViewportSize({width:667,height:375})
    const issue = zh ? '签发 Token' : 'Issue token'
    await button(issue,page).click()
    await dialog.getByRole('radio').first().click()
    await dialog.getByRole('switch',{name:reference,exact:true}).click()
    await button(issue).click()
    const issueText = await dialog.innerText()
    assert.match(issueText,conversionCopy)
    assert.doesNotMatch(issueText,obsolete)
    assert.equal(await body.locator('h4').count(),1)
    await press('Escape')
    for (const cell of (await dialog.getByRole('switch').all()).slice(0,7)) await cell.click()
    await button(issue).click()
    await inspectBody('issue')
    await checkActions('issue', button(zh ? '确认签发' : 'Confirm issuance'))
    assert.equal(writes.length,0)
    await press('Escape')
    await press('Escape')
    await button(zh ? '放弃更改' : 'Discard changes').click()
  }
  await page.setViewportSize(initialSize)
  await page.evaluate(() => localStorage.setItem('pmo-locale','zh-CN'))
}
