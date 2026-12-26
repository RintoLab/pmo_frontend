import { test, expect } from '../fixtures/base.ts'

test('草稿本创建、文档撰写与完结状态刷新持久化', async ({ page, runPrefix, seedApi, workbench }) => {
  const canaryBookTitle = `${runPrefix} · 既有对照草稿本`
  const bookTitle = `${runPrefix} · QA 验收草稿本`
  const bookDesc = `用于记录 ${runPrefix} 全流程浏览器正向验证结论与关键证据。`
  const noteTitle = `${runPrefix} · 首轮正向走查报告`
  const noteBody = `## 验收结论\n\n本次 ${runPrefix} 核心流程全部走通，写后刷新核验数据真实落盘。`

  await seedApi.createDraftBook({
    title: canaryBookTitle,
    description: '既有进行中草稿本对照项。',
  })

  await test.step('从首页点击左侧主导航「草稿本」进入列表并核对既有对照草稿本', async () => {
    await workbench.openHome()
    await workbench.navigateTo('草稿本')
    await expect(page.getByRole('heading', { level: 1, name: '草稿本' })).toBeVisible()

    await page.getByRole('searchbox', { name: '关键词' }).fill(runPrefix)
    await expect(page.getByRole('link', { name: canaryBookTitle, exact: true })).toBeVisible()
  })

  await test.step('点击「新建草稿本」填写名称与说明并保存，进入概览页核对「进行中」状态', async () => {
    await page.getByRole('button', { name: '新建草稿本' }).click()
    const dialog = page.getByRole('dialog', { name: '新建草稿本' })
    await expect(dialog).toBeVisible()

    await dialog.getByLabel('草稿本名称').fill(bookTitle)
    await dialog.getByLabel('目的与说明').fill(bookDesc)
    await dialog.getByRole('button', { name: '保存' }).click()
    await expect(dialog).toBeHidden()

    await expect(page.getByRole('heading', { level: 1, name: bookTitle })).toBeVisible()
    await expect(page.getByText(bookDesc)).toBeVisible()
    await expect(page.getByRole('button', { name: '标记完成' })).toBeVisible()
  })

  await test.step('在草稿本目录点击「新建文档」，写入多行 Markdown 正文并保存', async () => {
    const directory = page.getByRole('navigation', { name: '草稿本目录' })
    await directory.getByRole('button', { name: '新建文档' }).click()

    const docDialog = page.getByRole('dialog', { name: '新建文档' })
    await expect(docDialog).toBeVisible()
    await docDialog.getByLabel('文档标题').fill(noteTitle)
    await docDialog.getByRole('button', { name: '创建' }).click()
    await expect(docDialog).toBeHidden()

    await page.getByLabel('Markdown 正文').fill(noteBody)
    await page.getByRole('button', { name: '保存' }).click()

    await expect(page.getByText(`本次 ${runPrefix} 核心流程全部走通，写后刷新核验数据真实落盘。`)).toBeVisible()
    await expect(page.getByText('版本 2')).toBeVisible()
  })

  await test.step('刷新页面核验文档正文持久保留，再回概览页点击「标记完成」并二次刷新核验', async () => {
    await page.reload()
    await expect(page.getByText(`本次 ${runPrefix} 核心流程全部走通，写后刷新核验数据真实落盘。`)).toBeVisible()

    const directory = page.getByRole('navigation', { name: '草稿本目录' })
    await directory.getByRole('link', { name: '概览', exact: true }).click()
    await expect(page.getByRole('heading', { level: 1, name: bookTitle })).toBeVisible()

    await page.getByRole('button', { name: '标记完成' }).click()
    await expect(page.getByRole('button', { name: '重新打开' })).toBeVisible()

    await page.reload()
    await expect(page.getByRole('button', { name: '重新打开' })).toBeVisible()
  })
})
