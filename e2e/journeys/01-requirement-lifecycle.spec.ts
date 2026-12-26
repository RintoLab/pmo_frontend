import { test, expect } from '../fixtures/base.ts'
import { escapeRegExp } from '../pages/workbench.ts'

test('需求工作台创建、正文修订与刷新持久化', async ({ page, runPrefix, seedApi, workbench }) => {
  const canaryTitle = `${runPrefix} · 既有对照需求`
  const reqTitle = `${runPrefix} · 跨端正向验收需求`
  const initialBody = `初始业务目标：为 ${runPrefix} 建立可追溯的需求记录。`
  const appendedLine = `补充验收标准：刷新页面后该段落必须持久可见（${runPrefix}）。`

  await seedApi.createRequirement({
    title: canaryTitle,
    description: '既有对照记录，验证同页操作不会误改或覆盖无关需求。',
  })

  await test.step('打开首页需求工作台，按运行前缀检索并确认既有对照需求可见', async () => {
    await workbench.openHome()
    const searchBox = page.getByRole('searchbox', { name: '按名称搜索需求' })
    await searchBox.fill(runPrefix)
    await expect(page.getByRole('link', { name: new RegExp(escapeRegExp(canaryTitle)) })).toBeVisible()
  })

  await test.step('点击「新建需求」填写标题与初始描述并创建，在需求卡片核对后关闭弹窗', async () => {
    await page.getByRole('button', { name: '新建需求' }).click()
    const createDialog = page.getByRole('dialog', { name: '新建需求' })
    await expect(createDialog).toBeVisible()

    await createDialog.getByLabel('需求标题').fill(reqTitle)
    await createDialog.getByLabel('需求描述').fill(initialBody)
    await createDialog.getByRole('button', { name: '创建' }).click()
    await expect(createDialog).toBeHidden()

    const cardDialog = page.getByRole('dialog', { name: new RegExp(escapeRegExp(reqTitle)) })
    await expect(cardDialog).toBeVisible()
    await expect(cardDialog.getByText(initialBody)).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(cardDialog).toBeHidden()
  })

  await test.step('在需求树点击新需求进入详情页，点击「编辑正文」补充验收标准并保存', async () => {
    await page.getByRole('link', { name: new RegExp(escapeRegExp(reqTitle)) }).click()
    await expect(page.getByText(initialBody)).toBeVisible()

    await page.getByRole('button', { name: '编辑正文' }).click()
    await expect(page.getByRole('heading', { name: '编辑需求正文' })).toBeVisible()

    const updatedBody = `${initialBody}\n\n${appendedLine}`
    await page.getByLabel('需求描述').fill(updatedBody)
    await page.getByRole('button', { name: '保存' }).click()

    await expect(page.getByRole('status')).toContainText('正文已保存')
    await expect(page.getByText(appendedLine)).toBeVisible()
  })

  await test.step('刷新页面核验修订后正文持久生效，并返回需求列表确认新旧记录均完好', async () => {
    await page.reload()
    await expect(page.getByText(initialBody)).toBeVisible()
    await expect(page.getByText(appendedLine)).toBeVisible()

    await workbench.navigateTo('需求')
    const searchBox = page.getByRole('searchbox', { name: '按名称搜索需求' })
    await searchBox.fill(runPrefix)
    await expect(page.getByRole('link', { name: new RegExp(escapeRegExp(reqTitle)) })).toBeVisible()
    await expect(page.getByRole('link', { name: new RegExp(escapeRegExp(canaryTitle)) })).toBeVisible()
  })
})
