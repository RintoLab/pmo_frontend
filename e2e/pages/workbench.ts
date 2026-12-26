import { expect, type Locator, type Page } from '@playwright/test'

export type MainNavDestination = '需求' | '草稿本' | '文档' | '知识库' | '排期' | '话题' | '通知' | '设置'

export function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export class WorkbenchPage {
  readonly page: Page
  readonly mainNav: Locator
  private readonly onEnterUi: () => void

  constructor(page: Page, onEnterUi: () => void) {
    this.page = page
    this.mainNav = page.getByRole('navigation', { name: '主导航' })
    this.onEnterUi = onEnterUi
  }

  /**
   * 唯一允许调用 page.goto('/') 的真实消费者根入口。
   * 调用后立即锁定前置 seedApi，后续流程须完全通过真实页面控件完成。
   */
  async openHome(): Promise<void> {
    this.onEnterUi()
    await this.page.goto('/')
    await expect(this.page.getByRole('img', { name: 'Rinto PMO' })).toBeVisible()
    await expect(this.mainNav).toBeVisible()
  }

  /**
   * 像真人一样点击左侧主导航栏进入目标模块，禁止中途 page.goto('/深层路由')。
   */
  async navigateTo(destination: MainNavDestination): Promise<void> {
    await this.mainNav.getByRole('link', { name: destination, exact: true }).click()
  }
}
