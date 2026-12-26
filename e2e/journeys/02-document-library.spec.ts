import { Buffer } from 'node:buffer'
import { test, expect } from '../fixtures/base.ts'
import { escapeRegExp } from '../pages/workbench.ts'

test('独立文档库 Markdown 导入、星标置顶与刷新持久化', async ({ page, runPrefix, seedApi, workbench }) => {
  const canaryTitle = `${runPrefix} · 既有对照文档`
  const docTitle = `${runPrefix} · 团队交接验收手册`
  const docSummary = `本手册用于核验 ${runPrefix} 独立文档从文件导入到置顶落盘的完整链路。`
  const markdownFileContent = `# ${docTitle}\n\n${docSummary}\n\n## 核验要点\n\n- 导入后正文标题与列表正常渲染。\n- 返回列表点击星标置顶后刷新不丢失。\n`

  await seedApi.createNativeDocument({
    title: canaryTitle,
    markdown: `# ${canaryTitle}\n\n既有独立文档对照内容。`,
  })

  await test.step('从首页点击左侧主导航「文档」进入独立文档库并核对既有对照文档', async () => {
    await workbench.openHome()
    await workbench.navigateTo('文档')
    await expect(page.getByRole('heading', { level: 1, name: '文档' })).toBeVisible()

    const filterInput = page.getByRole('searchbox', { name: '按名称筛选' })
    await filterInput.fill(runPrefix)
    await expect(page.getByRole('link', { name: new RegExp(escapeRegExp(canaryTitle)) })).toBeVisible()
  })

  await test.step('点击「导入文档」，选择 Markdown 文件预览无误后确认导入', async () => {
    await page.getByRole('button', { name: '导入文档' }).click()
    const importDialog = page.getByRole('dialog', { name: '导入文档' })
    await expect(importDialog).toBeVisible()

    const chooserPromise = page.waitForEvent('filechooser')
    await importDialog.getByText('选择文件', { exact: true }).click()
    const fileChooser = await chooserPromise
    await fileChooser.setFiles({
      name: `${runPrefix}-handbook.md`,
      mimeType: 'text/markdown',
      buffer: Buffer.from(markdownFileContent, 'utf8'),
    })

    await expect(importDialog.getByLabel('标题')).toHaveValue(docTitle)
    await importDialog.getByRole('button', { name: '预览结果' }).click()
    await expect(importDialog.getByText(docSummary)).toBeVisible()

    await importDialog.getByRole('button', { name: '导入' }).click()
    await expect(importDialog).toBeHidden()
  })

  await test.step('在文档阅读页核对正文渲染，再通过主导航返回文档库点击星标置顶', async () => {
    await expect(page.getByRole('heading', { level: 1, name: docTitle })).toBeVisible()
    await expect(page.getByText(docSummary)).toBeVisible()

    await workbench.navigateTo('文档')
    const filterInput = page.getByRole('searchbox', { name: '按名称筛选' })
    await filterInput.fill(runPrefix)

    const pinButton = page.getByRole('button', { name: `置顶「${docTitle}」` })
    await expect(pinButton).toBeVisible()
    await pinButton.click()

    const unpinButton = page.getByRole('button', { name: `取消置顶「${docTitle}」` })
    await expect(unpinButton).toHaveAttribute('aria-pressed', 'true')
  })

  await test.step('刷新页面核验置顶状态持久保留，且既有对照文档仍为未置顶状态', async () => {
    await page.reload()
    const filterInput = page.getByRole('searchbox', { name: '按名称筛选' })
    await filterInput.fill(runPrefix)

    await expect(page.getByRole('button', { name: `取消置顶「${docTitle}」` })).toHaveAttribute('aria-pressed', 'true')
    await expect(page.getByRole('button', { name: `置顶「${canaryTitle}」` })).toHaveAttribute('aria-pressed', 'false')
  })
})
