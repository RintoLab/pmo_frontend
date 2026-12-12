import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { createBrowserRouter, RouterProvider } from 'react-router-dom'
import App from '@/App'
import { loadRuntimeConfig } from '@/config'
import { FlashProvider } from '@/components/ui/flash'
import { I18nProvider } from '@/i18n/I18nProvider'
import { ThemeProvider } from '@/theme/ThemeProvider'
import '@/index.css'

// 过滤已知的良性 ResizeObserver 错误。Radix useSize（Popper 箭头测量）在
// RO 回调里同步 setState，浏览器会把当帧放不下的通知推迟到下一帧，并以
// uncaught error 形式上报这条消息；并非真实错误。精确匹配消息文本，
// 不影响其他错误的正常上报。
const BENIGN_RESIZE_OBSERVER_MESSAGES = [
  'ResizeObserver loop completed with undelivered notifications',
  'ResizeObserver loop limit exceeded', // Safari / 旧版 Chrome 措辞
]

window.addEventListener(
  'error',
  (event) => {
    if (
      typeof event.message === 'string' &&
      BENIGN_RESIZE_OBSERVER_MESSAGES.some((msg) => event.message.includes(msg))
    ) {
      event.preventDefault()
      event.stopImmediatePropagation()
    }
  },
  true,
)

const root = document.getElementById('root')
if (!root) {
  throw new Error('Root element #root not found')
}

async function start(container: HTMLElement) {
  try {
    await loadRuntimeConfig()
  } catch {
    container.setAttribute('role', 'alert')
    container.textContent = '无法加载页面配置（/config.json）。请检查服务后刷新页面。'
    return
  }

  // Data router enables useBlocker for unsaved forms, including browser Back.
  const router = createBrowserRouter([{ path: '*', element: <App /> }])
  createRoot(container).render(
    <StrictMode>
      <I18nProvider>
        <ThemeProvider>
          <FlashProvider>
            <RouterProvider router={router} />
          </FlashProvider>
        </ThemeProvider>
      </I18nProvider>
    </StrictMode>,
  )
}

void start(root)
