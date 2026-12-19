import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'
import type { CaseReturnState } from '@/lib/cases/returnLocation'
import { CaseCard, More } from '../cases/CaseViews'
import { LinkPicker } from '../cases/LinkPicker'
import type { UseKnowledgeCaseContextResult } from './useKnowledgeCaseContext'

export function CaseContextSection({ context, returnState }: {
  context: UseKnowledgeCaseContextResult; returnState?: CaseReturnState
}) {
  const t = useT()
  const [picking, setPicking] = useState(false)
  return <section data-case-context-slot="" tabIndex={0} aria-label={t('cases.context')}
    className="max-h-[38dvh] min-w-0 shrink-0 space-y-2 overflow-auto border-t border-border bg-muted/40 p-3 outline-offset-[-2px] [overflow-wrap:anywhere]">
    <header className="flex flex-wrap items-center justify-between gap-2">
      <h2 className="m-0 font-sans text-sm">{t('cases.context')}</h2>
      {context.canLink && !context.unauthorized && !picking && <Button disabled={context.mutating} onClick={() => setPicking(true)}>{t('cases.contextAdd')}</Button>}
    </header>
    {context.unauthorized ? <p role="alert">{context.error?.summary ?? t('common.loadFailed')}</p> : <>
      {context.mutationError && <p role="alert">{context.mutationError.summary} <Button onClick={context.retry}>{t('cases.verify')}</Button></p>}
      {context.canLink && picking && <LinkPicker type="case" busy={context.mutating} existing={context.items.map(item => item.id)}
        onCancel={() => setPicking(false)} onPick={async link => { if (await context.linkCase(link.targetId)) setPicking(false) }} />}
      {context.status === 'loading' ? <p role="status">{t('common.loading')}</p> : context.status === 'error' ?
        <div role="alert"><Button onClick={context.retry}>{t('cases.contextFail')}</Button></div> : context.status === 'empty' ?
          <p role="status">{t('cases.empty')}</p> : <>
            {context.items.map(item => <CaseCard key={item.id} item={item} returnState={returnState}>
              {context.canUnlink && <Button size="sm" variant="ghost" className="whitespace-normal" disabled={context.mutating}
                onClick={() => void context.unlinkCase(item.id)}>{t('cases.contextRemove')}</Button>}
            </CaseCard>)}
            <More page={context} onMore={context.loadMore} />
          </>}
    </>}
  </section>
}
