import { useMemo, useState } from 'react'
import type { CaseLinkTargetKind, CasePeerItem, CaseRelationKind } from '@/api/cases'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { useT } from '@/i18n/context'
import type { PendingCaseLink } from '@/lib/cases/registerRequest'
import { More, panel, selectClass } from './CaseViews'
import { useLinkTargetPicker } from './useLinkTargetPicker'

export function LinkPicker({ type, sourceId, existing, peers, onPick, onCancel, busy }: {
  type: CaseLinkTargetKind
  sourceId?: string
  existing: string[]
  peers?: CasePeerItem[]
  onPick: (link: PendingCaseLink, title: string) => void
  onCancel: () => void
  busy?: boolean
}) {
  const t = useT()
  const [relation, setRelation] = useState<CaseRelationKind>('supplements')
  const [selected, setSelected] = useState('')
  const ids = useMemo(() => new Set(existing), [existing])
  const picker = useLinkTargetPicker(type, {
    sourceCaseId: sourceId, existingTargetIds: ids, existingCasePeers: peers, relationKind: relation,
  })
  const ready = picker.status === 'ready' && !picker.queryError
  const choice = ready && picker.options.find(o => o.id === selected && !o.disabledReason)
  return <fieldset className={panel} disabled={busy}>
    <legend className="font-semibold">{t('cases.find')} · {t(`cases.${type}`)}</legend>
    {type === 'case' && sourceId !== undefined && <label className="flex flex-wrap items-center gap-2">{t('cases.relation')}
      <select className={selectClass} value={relation} onChange={e => setRelation(e.target.value as CaseRelationKind)}>
        <option value="supplements">{t('cases.supplements')}</option>
        <option value="replaces">{t('cases.replaces')}</option>
      </select>
    </label>}
    <Input type="search" aria-label={t('cases.find')} placeholder={t('cases.find')} value={picker.query}
      onChange={e => { setSelected(''); picker.setQuery(e.target.value) }} />
    {picker.queryError ? <div role="alert">{t('cases.queryLimit')}</div> : picker.error ?
      <div role="alert">{picker.error.summary} <Button onClick={picker.reload}>{t('common.retry')}</Button></div> :
      !ready ? <div role="status">{t('common.loading')}</div> : <>
        {!picker.options.length && <p role="status">{t('cases.noResults')}</p>}
        <div className="max-h-56 divide-y divide-border overflow-auto">
          {picker.options.map(o => <label key={o.id} className="flex items-start gap-2 p-2 hover:bg-muted">
            <input type="radio" name="case-target" className="mt-1" disabled={!!o.disabledReason} checked={selected === o.id} onChange={() => setSelected(o.id)} />
            <span className="min-w-0">{o.title} · {o.shortId}
              {o.badges.map(b => <span key={b}> · {t(`cases.${b as 'confirmed' | 'pending' | 'unconfirmed' | 'pending_delete'}`)}</span>)}
              {o.disabledReason && <span> · {t(`cases.${o.disabledReason}`)}</span>}
            </span>
          </label>)}
          <More page={picker} onMore={picker.loadMore} />
        </div>
      </>}
    {choice && <p>{choice.title} · {choice.id}</p>}
    <div className="flex flex-wrap gap-2">
      <Button onClick={onCancel}>{t('common.cancel')}</Button>
      <Button variant="primary" disabled={!choice} onClick={() => {
        if (choice) onPick(type === 'case' ? { targetKind: type, targetId: choice.id, kind: relation } :
          { targetKind: type, targetId: choice.id }, choice.title)
      }}>{t('cases.select')}</Button>
    </div>
  </fieldset>
}
