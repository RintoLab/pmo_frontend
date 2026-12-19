import type { McpCredential } from '@/api/mcpTokens'
import { Badge } from '@/components/ui/badge'
import { useT } from '@/i18n/context'
import { useCopy } from './copy'
import { project, type Projection } from './permissions'
import { CapabilityPicker, History } from './CapabilityPicker'
import type { Outcome, Review } from './changes'

export function Risk({ items, mode }: {
  items: { value: Projection; token?: McpCredential }[]
  mode?: Review['mode']
}) {
  const { copy } = useCopy()
  const affected = items.filter(x => x.value.createRisk)
  const caseWriteAffected = items.filter(x => x.value.caseWriteRisk === 'added')
  const caseContextAffected = items.some(x => x.value.caseContextRisk)
  const keys = new Set(items.flatMap(x => x.value.rows.flatMap(row => row.current)))
  return <div id="grant-risks" className="space-y-2 rounded-md border-l-4 border-warning bg-warning-soft p-3 text-warning [overflow-wrap:anywhere]">
    {(mode === 'batch' || mode === 'single') && <p className="font-semibold">
      {mode === 'batch' && copy('包含筛选外的 Agent，不含个人。','Includes filtered-out agents, not personal credentials. ')}
      {copy('补齐每枚凭据已有权限格的全部缺项，包括过去有意未授的操作。没有一键撤回。','Fills every occupied cell on each credential, including intentionally withheld actions. No bulk undo.')}
    </p>}
    {!!affected.length && <div className="font-semibold">
      {copy('即使未授予特殊操作，在开放需求下成功创建首个子需求时，原需求也会清除自身估值并释放已有排期。仅配置权限或编辑标题、描述、优先级不会触发此变化。','Creating the first child under an open requirement clears its own estimate and releases its schedule, even without special actions. Configuring grants or editing title, description or priority does not.')}
      {affected.map(({ token, value }) => <p key={token?.id ?? 'issue'}>{value.createRisk === 'added' ? copy('新增创建','Adding creation') : copy('保留创建','Retaining creation')} <code>{token?.id}</code></p>)}
    </div>}
    {!!caseWriteAffected.length && <p className="font-semibold">
      {copy('授予或补齐案例写权限会连带授予修改他人记录、标记待删除及取消他人待删除标记（不包含永久删除）。', 'Granting or completing case write also grants editing others’ cases, marking pending delete, and clearing others’ pending-delete marks (never permanent delete).')}
    </p>}
    {caseContextAffected && <p>
      {copy('案例联读（case-context）配合知识读取即可看到相关短判断摘要；短文本可能已是完整结论，但不会授予案例详情权。', 'Case context paired with knowledge reads exposes related short decision summaries; a short summary may already contain the full decision, without granting case-show.')}
    </p>}
    {['tool:document-create', 'tool:document-update_content', 'tool:document-create_annotation','tool:document-reply_annotation'].some(k => keys.has(k)) &&
      <p>{copy('正文或批注引用提案可能自动固定差异，无需显式固定权限。','Referencing proposals in content or annotations can pin diffs automatically without the pin tool.')}</p>}
    <p>{copy('按整格授权。保存为完整或空后，不能在这里拼回原部分权限。','Grants apply to the entire cell. After filling or clearing it, you cannot recreate its old subset here.')}</p>
  </div>
}

const variants = { verified: 'success', rejected: 'danger', pending: 'accent', unknown: 'warning', unsent: 'muted' } as const

export function ReviewDetails({ review, outcomes, done }: {
  review: Review; outcomes: ReadonlyMap<string, Outcome>; done: boolean
}) {
  const { label } = useCopy()
  const t = useT()
  const items = review.changes.map(({ token, target }) => ({
    token, value: project(token.capability_keys, target, review.data.cells),
  }))
  const uncertain = [...outcomes.values()].some(result => result.state === 'unknown')
  return <div className="space-y-3 [overflow-wrap:anywhere]">
    {!done && !!items.length && <Risk items={items} mode={review.mode} />}
    {!items.length && <p>{label('noChange')}</p>}
    {done && uncertain && <p role="alert" className="rounded-md bg-warning-soft p-3 text-warning">{t('mcpTokens.matrix.unconfirmed')}</p>}
    {done && outcomes.size < items.length && <p>{t('mcpTokens.matrix.skipped')}</p>}
    {items.map(({ token, value }) => {
      const result = outcomes.get(token.id)
      const state = result?.state ?? 'unsent'
      return <section key={token.id} className="rounded-md border border-border bg-background px-3 py-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="min-w-0 font-sans text-[13px] font-semibold">{token.actor.name} · <code className="text-xs font-normal">{token.id}</code></h3>
          {(done || result) && <p role="status">
            <Badge variant={variants[state]}>{label(state)}</Badge>
            {result?.state === 'rejected' && ' · ' + label(result.reason)}
          </p>}
        </div>
        {!done && <div className="mt-2">
          <History token={token} />
          {review.mode === 'replace' && !value.unclassified.length && !value.rows.some(row => row.current.length) &&
            <p className="font-semibold">{t('mcpTokens.matrix.empty')}</p>}
          <CapabilityPicker value={value} review />
        </div>}
      </section>
    })}
    {!!review.skipped.length && <section>
      <h3 className="font-sans text-[13px] font-semibold">{label('skipped')}</h3>
      {review.skipped.map(({ token, reason }) => <p key={token.id} className="flex flex-wrap justify-between gap-x-2 border-b border-border py-2">
        <span className="min-w-0">{token.actor.name} · <code className="text-xs">{token.id}</code></span>
        <span className="text-muted-foreground">{label(reason!)}</span>
      </p>)}
    </section>}
  </div>
}
