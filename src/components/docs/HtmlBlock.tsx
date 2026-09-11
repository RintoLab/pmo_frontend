import type { ReactNode } from 'react'
import { Code, Eye } from 'lucide-react'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useT } from '@/i18n/context'

// Put the policy before user markup, including when it contains a full HTML document.
// The empty iframe sandbox also blocks scripts, forms, popups, and parent access.
const PREVIEW_HEAD = `<!doctype html>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'none'; style-src 'unsafe-inline' https:; img-src https: data:; font-src https: data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>:root { color-scheme: light; } body { margin: 16px; font-family: system-ui, sans-serif; }</style>
`

export function HtmlBlock({ code, source }: { code: string; source: ReactNode }) {
  const t = useT()

  return (
    <Tabs defaultValue="preview" className="my-3 gap-0 overflow-hidden rounded-lg border border-border">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/40 px-3 py-1.5">
        <span className="font-mono text-[0.72rem] tracking-wide text-muted-foreground">HTML</span>
        <TabsList aria-label={t('doc.block.html.view')}>
          <TabsTrigger value="preview" className="px-2.5 py-1 text-xs">
            <Eye />
            {t('doc.block.html.preview')}
          </TabsTrigger>
          <TabsTrigger value="source" className="px-2.5 py-1 text-xs">
            <Code />
            {t('doc.block.html.source')}
          </TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="preview">
        <div className="h-96 min-h-40 resize-y overflow-hidden">
          <iframe
            title={t('doc.block.html.title')}
            srcDoc={PREVIEW_HEAD + code}
            sandbox=""
            referrerPolicy="no-referrer"
            loading="lazy"
            className="block h-full w-full border-0 bg-white"
          />
        </div>
      </TabsContent>
      <TabsContent value="source" className="[&>figure]:my-0 [&>figure]:rounded-none [&>figure]:border-0">
        {source}
      </TabsContent>
    </Tabs>
  )
}
