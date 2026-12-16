import type { McpCredential } from '@/api/mcpTokens'
import { useCopy } from './copy'
import { project, type Projection } from './permissions'
import { CapabilityPicker, History } from './CapabilityPicker'
import type { Outcome, Review } from './changes'

export function Risk({ items }: { items: { value: Projection; token?: McpCredential }[] }) {
  const { copy } = useCopy()
  const affected = items.filter(x => x.value.createRisk)
  const keys = new Set(items.flatMap(x => x.value.rows.flatMap(row => row.current)))
  return <div id="grant-risks" className="space-y-2 rounded border p-3 [overflow-wrap:anywhere]">
    {!!affected.length && <div className="font-semibold">
      {copy('即使未授予特殊操作，在开放需求下成功创建首个子需求时，原需求也会清除自身估值并释放已有排期。仅配置权限或编辑标题、描述、优先级不会触发此变化。','Creating the first child under an open requirement clears its own estimate and releases its schedule, even without special actions. Configuring grants or editing title, description or priority does not.')}
      {affected.map(({ token, value }) => <p key={token?.id ?? 'issue'}>{value.createRisk === 'added' ? copy('新增创建','Adding creation') : copy('保留创建','Retaining creation')} {token?.id}</p>)}
    </div>}
    {['tool:document-create', 'tool:document-update_content', 'tool:document-create_annotation','tool:document-reply_annotation'].some(k => keys.has(k)) &&
      <p>{copy('正文或批注引用提案可能自动固定差异，无需显式固定权限。','Referencing proposals in content or annotations can pin diffs automatically without the pin tool.')}</p>}
    <p>{copy('按整格授权。保存为完整或空后，不能在这里拼回原部分权限。','Grants apply to the entire cell. After filling or clearing it, you cannot recreate its old subset here.')}</p>
  </div>
}

export function ReviewDetails({ review, outcomes, done }: {
  review: Review; outcomes: ReadonlyMap<string, Outcome>; done: boolean
}) {
  const { copy, label } = useCopy()
  const items = review.changes.map(({ token, target }) => ({
    token, value: project(token.capability_keys, target, review.data.cells),
  }))
  return <div className="space-y-3 [overflow-wrap:anywhere]">
    {!done && review.mode !== 'replace' && <p className="font-semibold">
      {review.mode === 'batch' && copy('包含筛选外的 Agent，不含个人。','Includes filtered-out agents, not personal credentials. ')}
      {copy('补齐本枚所有已有格，包括过去有意未授的缺项。没有一键撤回。','Fills every occupied cell on each credential, including intentionally withheld actions. No bulk undo.')}
    </p>}
    {!done && !!items.length && <Risk items={items} />}
    {!items.length && <p>{label('noChange')}</p>}
    {items.map(({ token, value }) => {
      const result = outcomes.get(token.id)
      return <section key={token.id} className="rounded border p-3">
        <h3 className="font-semibold">{token.actor.name} · {token.id}</h3>
        {(done || result) && <p role="status">{label(result?.state ?? 'unsent')}
          {result?.state === 'rejected' && ' · ' + label(result.reason)}
        </p>}
        {!done && <>
          <History token={token} />
          <CapabilityPicker value={value} review />
        </>}
      </section>
    })}
    {!!review.skipped.length && <section>
      <h3 className="font-semibold">{label('skipped')}</h3>
      {review.skipped.map(({ token, reason }) => <p key={token.id}>{token.actor.name} · {token.id} · {label(reason!)}</p>)}
    </section>}
    {done && <p>{copy('请刷新核对当前范围。已满足不代表本次成功，重做需重新预览确认。','Refresh to check current grants. A match does not confirm this attempt. Start a new preview before trying again.')}</p>}
  </div>
}
