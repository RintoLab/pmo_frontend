import { useEffect, useState } from 'react'
import { useDocReaderSettings } from '@/hooks/DocReaderSettingsContext'
import { useT } from '@/i18n/context'
import { resolveMermaidTheme } from '@/lib/mermaidThemes'
import { useTheme } from '@/theme/context'

/**
 * Mermaid 图表渲染。
 *
 * mermaid 体积大且只在出现 ```mermaid 代码块时才需要，因此走动态 import，
 * 全局共享一个加载 promise；渲染经队列串行化（mermaid.render 并发不安全）。
 * 主题：阅读设置 mermaidTheme 为 auto 时跟随应用主题配套，
 * 选具体项则覆盖配套（见 theme/companions）。
 */

type Mermaid = typeof import('mermaid')['default']

let mermaidLoader: Promise<Mermaid> | null = null

function loadMermaid(): Promise<Mermaid> {
  mermaidLoader ??= import('mermaid').then((m) => m.default)
  return mermaidLoader
}

let renderQueue: Promise<unknown> = Promise.resolve()

function enqueueRender<T>(fn: () => Promise<T>): Promise<T> {
  const next = renderQueue.then(fn, fn)
  renderQueue = next.catch(() => undefined)
  return next
}

let idSeq = 0

export function MermaidBlock({ code }: { code: string }) {
  const t = useT()
  const { settings } = useDocReaderSettings()
  const { resolved } = useTheme()
  const mermaidTheme = resolveMermaidTheme(settings.mermaidTheme, resolved)
  const [svg, setSvg] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    // 每次渲染用全新 id：避免 StrictMode 双跑 / 主题切换重渲染时撞 id
    const renderId = `mmd-${Date.now().toString(36)}-${idSeq++}`
    setSvg(null)
    setError(null)

    loadMermaid()
      .then((mermaid) =>
        enqueueRender(async () => {
          mermaid.initialize({
            startOnLoad: false,
            securityLevel: 'strict',
            theme: mermaidTheme,
          })
          try {
            const { svg: out } = await mermaid.render(renderId, code)
            if (!cancelled) setSvg(out)
          } catch (err) {
            // 解析失败时 mermaid 会把报错图插进以该 id 命名的临时节点，需手动清掉
            document.getElementById(renderId)?.remove()
            document.getElementById(`d${renderId}`)?.remove()
            if (!cancelled) setError(err instanceof Error ? err.message : String(err))
          }
        }),
      )
      .catch((err: unknown) => {
        if (!cancelled) setError(err instanceof Error ? err.message : String(err))
      })

    return () => {
      cancelled = true
    }
  }, [code, mermaidTheme])

  if (error !== null) {
    return (
      <figure className="my-3 overflow-hidden rounded-lg border border-border bg-[#1d2021]">
        <figcaption className="flex items-center gap-2 border-b border-white/10 px-3 py-1 font-mono text-[0.72rem] tracking-wide uppercase">
          <span className="text-white/70">mermaid</span>
          <span className="text-red-400 normal-case">
            {t('doc.block.mermaid.error')}
          </span>
        </figcaption>
        <pre className="overflow-x-auto p-3.5 font-mono text-[0.91em] leading-relaxed text-[#ebdbb2]">
          <code>{code}</code>
        </pre>
      </figure>
    )
  }

  if (svg === null) {
    return (
      <div className="my-3 flex min-h-16 items-center justify-center rounded-lg border border-dashed border-border bg-muted/60 px-4 py-4 text-[0.85rem] text-muted-foreground">
        {t('doc.block.mermaid.pending')}
      </div>
    )
  }

  return (
    // securityLevel: 'strict' 下 mermaid 已用 DOMPurify 消毒输出
    <div
      className="my-3 overflow-x-auto rounded-lg border border-border bg-card p-3 [&>svg]:mx-auto [&>svg]:max-w-full"
      // eslint-disable-next-line react/no-danger -- mermaid strict 模式已消毒
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  )
}
