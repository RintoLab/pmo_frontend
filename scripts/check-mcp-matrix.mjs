// Isolated view checks; the actual request and dialog flows live in check-mcp-tokens.mjs.
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { chromium } from 'playwright-core'
import { createServer } from 'vite'

const html = `<!DOCTYPE html><html lang="zh-CN" data-theme="light"><head>
<meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body><div id="root"></div><script type="module">
import { createElement as h, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { I18nProvider } from '/src/i18n/I18nProvider.tsx'
import { useI18n } from '/src/i18n/context.ts'
import { Modal } from '/src/components/ui/modal.tsx'
import { Button } from '/src/components/ui/button.tsx'
import { GrantLegend, GrantMatrix } from '/src/pages/settings/mcp-tokens/GrantMatrix.tsx'
import '/src/index.css'
function Sample() {
  const [changed, change] = useState({})
  const zh = useI18n().locale === 'zh-CN'
  const columns = zh ? ['读', '写', '标签绑定／解绑', '特殊操作'] : ['Read', 'Write', 'Bind / unbind labels', 'Special operations']
  const names = zh ? ['文档', '批注', '需求', '草稿本', '计划分析'] : ['Documents', 'Annotations', 'Requirements', 'Draft books', 'Planning analysis']
  const rows = names.map((name, id) => ({ name, id: String(id),
    controls: columns.map((col, ix) => {
      if ((id === 1 && ix >= 2) || (id === 2 && ix === 2) || (id === 4 && ix > 0)) return null
      const key = id + ':' + ix
      const partial = id === 0 && ix === 0
      return { partial, changed: !!changed[key], checked: (ix % 2 === 0) !== !!changed[key],
        description: partial ? (zh ? '已有：文档详情' : 'Held: document details') : name + ' ' + col,
        onToggle: () => change(prev => ({ ...prev, [key]: !prev[key] })) }
    }),
    detail: id === 0 && h('p',{className:'pb-2 text-xs'},zh ? '读 · 差 8 项。已有：文档详情' : 'Read · 8 missing. Held: document details'),
  }))
  return h(Modal,{open:true,wide:true,hideClose:true,className:'mcp-token-dialog',title:zh?'编辑权限':'Edit grants',onClose(){},
    footer:h(Button,null, zh?'再次保存并补全本枚':'Save again and complete this token')},
    h('div',{className:'space-y-3'},h(GrantLegend),h(GrantMatrix,{columns,rows})))
}
createRoot(document.getElementById('root')).render(h(I18nProvider,null,h(Sample)))
</script></body></html>`

const server = await createServer({
  mode: 'test', configFile: false, resolve: { alias: { '@': resolve('src') } },
  server: { host: '127.0.0.1', port: 0 },
  plugins: [react(), tailwindcss(), { name: 'matrix-fixture', configureServer(server) {
    server.middlewares.use(async (req, res, next) => {
      if (req.url !== '/matrix') return next()
      res.setHeader('Content-Type', 'text/html')
      res.end(await server.transformIndexHtml('/matrix', html))
    })
  } }],
})
const dir = process.env.SCREENSHOT_DIR
if (dir) mkdirSync(dir, { recursive: true })
let browser
try {
  await server.listen()
  browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
  const errors = []
  for (const locale of ['zh-CN', 'en-US']) {
    const page = await browser.newPage({ locale, hasTouch: true, viewport: { width: 1100, height: 860 } })
    page.on('pageerror', error => errors.push(error.message))
    const shot = async label => {
      if (dir) await page.screenshot({ path: join(dir, `matrix-${locale}-${label}.png`) })
    }
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/matrix`)
    const controls = page.getByRole('switch')
    const read = page.getByRole('switch', { name: locale === 'zh-CN' ? '文档 · 读' : 'Documents · Read', exact: true })
    await read.waitFor({ timeout: 8000 })
    await page.addStyleTag({ content: '*, *::before, *::after { transition: none !important; animation: none !important; }' })
    await page.evaluate(() => document.fonts.ready)
    assert.equal(await controls.count(), 14)
    assert.match(await read.ariaSnapshot(), /checked/)
    assert.match(await read.evaluate(el => document.getElementById(el.getAttribute('aria-describedby')).textContent), /文档详情|document details/)
    const next = page.locator('.grant-row').nth(1)
    const before = await next.boundingBox()
    await read.press('Space')
    assert.equal(await read.getAttribute('aria-checked'), 'false')
    await controls.nth(1).press('Enter')
    assert.equal(await controls.nth(1).getAttribute('aria-checked'), 'true')
    assert.deepEqual(await next.boundingBox(), before)
    await read.tap()
    assert.equal(await read.getAttribute('aria-checked'), 'true')
    assert.equal(await controls.nth(1).getAttribute('aria-checked'), 'true')
    await controls.nth(2).press('Space')
    await shot('wide')
    for (const theme of ['light','dark','doom-one-light','doom-one','solarized','dracula','catppuccin-latte','gruvbox-light','flexoki','nord','catppuccin-mocha','tokyo-night','gruvbox','flexoki-dark']) {
      const min = await page.evaluate(theme => {
        document.documentElement.dataset.theme = theme
        function lum(value) {
          const [r,g,b] = value.match(/\d+/g).map(Number).map(c => c / 255).map(c => c < .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
          return .05 + .2126*r + .7152*g + .0722*b
        }
        const bg = ['.grant-matrix','[role=dialog]'].map(selector => lum(getComputedStyle(document.querySelector(selector)).backgroundColor))
        return Math.min(...Array.from(document.querySelectorAll('.grant-track'), track => {
          const style = getComputedStyle(track)
          const surface = lum(style.backgroundColor)
          return Math.min(...[...bg,lum(style.color)].map(l => Math.max(surface/l, l/surface)))
        }))
      }, theme)
      assert.ok(min >= 3, `${theme} contrast ${min}`)
      if (theme === 'dark') await shot(theme)
    }
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.emulateMedia({ forcedColors: 'active' })
    await shot('forced')
    await page.emulateMedia({ forcedColors: 'none' })
    for (const width of [667, ...Array.from({ length: 21 }, (_, i) => 640 - i), 390, 320]) {
      await page.setViewportSize({ width, height: width === 667 ? 375 : 780 })
      const bounds = await page.evaluate(() => {
        const dialog = document.querySelector('[role=dialog]')
        const cells = Array.from(dialog.querySelectorAll('.grant-row:first-of-type .grant-cell'))
        return {
          columns: new Set(cells.map(c => c.getBoundingClientRect().left)).size,
          overflow: [dialog, ...dialog.querySelectorAll('[data-slot=dialog-body],.grant-grid,.grant-cell,button')].some(el => el.scrollWidth > el.clientWidth + 1),
          small: Array.from(dialog.querySelectorAll('button')).some(el => el.offsetHeight < 44 || el.offsetWidth < 44),
        }
      })
      assert.deepEqual(bounds, { columns: width <= 620 ? 2 : 4, overflow: false, small: false }, `${locale} ${width}: ${JSON.stringify(bounds)}`)
      if ([667,621,620,390,320].includes(width)) await shot(width)
      if (width !== 667 && width !== 320) continue
      await read.focus()
      for (const key of ['Tab', 'Shift+Tab']) {
        for (let i = 1; i < 14; i++) {
          await page.keyboard.press(key)
          const visible = await page.evaluate(() => {
            const button = document.activeElement
            const { left, top, width, height } = button.getBoundingClientRect()
            return button.matches('[role=switch]') && [top + 3, top + height - 3].every(y =>
              button.contains(document.elementFromPoint(left + width / 2, y)))
          })
          assert.ok(visible, `${locale} ${width}: ${key} ${i} obscured`)
        }
      }
      await page.locator('[data-slot=dialog-body]').evaluate(el => { el.scrollTop = 0 })
    }
    await page.close()
  }
  assert.deepEqual(errors, [])
  console.log(`Matrix OK: ${browser.version()}, 2 languages, 14 themes, keyboard, touch and breakpoints`)
} finally {
  await browser?.close()
  await server.close()
}
