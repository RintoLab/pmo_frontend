import { Code, Link2 } from 'lucide-react'
import { resolveReferences } from '@/api/references'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'

export type CopyableReferenceType = 'document' | 'block' | 'annotation' | 'proposal' | 'requirement' | 'draft_book'

export function ReferenceCopyMenu({ type, id, className, beforeCopy }: {
  type: CopyableReferenceType
  id: string
  className?: string
  beforeCopy?: () => Promise<unknown>
}) {
  const t = useT()
  const label = t(`reference.copy.trigger.${type}`)
  const uri = `rinto://${type}/${encodeURIComponent(id)}`
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" aria-label={label} title={label} className={className}
          onClick={(event) => event.stopPropagation()}>
          <Link2 aria-hidden className="size-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" onClick={(event) => event.stopPropagation()}>
        <ReferenceCopyItems key={uri} uri={uri} beforeCopy={beforeCopy} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// The menu content is mounted on open, so rendering a long document does not
// resolve every block up front. The clipboard write stays in the select gesture.
function ReferenceCopyItems({ uri, beforeCopy }: { uri: string; beforeCopy?: () => Promise<unknown> }) {
  const t = useT()
  const flash = useFlash()
  const query = useAsync(async (signal) => {
    const [reference] = (await resolveReferences([uri], signal)).data
    if (reference?.state !== 'ok' || reference.uri !== uri) return null
    return reference
  }, [uri])
  const pending = query.status === 'loading'
  const reference = query.status === 'success' ? query.data : null
  const webUrl = reference?.web_url

  async function copy(value: string, kind: 'web' | 'internal') {
    try {
      // A temporary proposal ID must become durable before its URL leaves PMO.
      await beforeCopy?.()
      await navigator.clipboard.writeText(value)
      flash.success(t(`reference.copy.${kind}.copied`))
    } catch {
      flash.error(t('reference.copy.failed'))
    }
  }

  return <>
    <DropdownMenuItem disabled={!webUrl} onSelect={() => { if (webUrl) void copy(webUrl, 'web') }}>
      <Link2 aria-hidden />{t('reference.copy.web')}
    </DropdownMenuItem>
    <DropdownMenuItem disabled={!reference} onSelect={() => { if (reference) void copy(reference.uri, 'internal') }}>
      <Code aria-hidden />{t('reference.copy.internal')}
    </DropdownMenuItem>
    {pending || !webUrl ? (
      <p role="status" className="max-w-52 px-2 py-1 text-xs text-muted-foreground">
        {t(pending ? 'reference.copy.loading' : query.error ? 'reference.copy.loadFailed' : 'reference.copy.unavailable')}
      </p>
    ) : null}
  </>
}
