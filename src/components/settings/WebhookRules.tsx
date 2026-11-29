import { useState } from 'react'
import { listProjects } from '@/api/projects'
import { createPublishWebhookRule, deletePublishWebhookRule, listPublishWebhookRules, testPublishWebhookRule, updatePublishWebhookRule } from '@/api/publishWebhooks'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, Select, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import type { PublishWebhookRule as Rule } from '@/types/publishWebhooks'

export default function WebhookRules({ onQueued, onChanged }: { onQueued: (id: string) => void; onChanged: () => void }) {
  const t = useT()
  const rules = useAsync(async signal => (await listPublishWebhookRules(signal)).data)
  const projects = useAsync(async signal => (await listProjects(signal)).data)
  const [editing, setEditing] = useState<Rule | 'new' | null>(null)
  const [deleting, setDeleting] = useState<Rule | null>(null)
  const [name, setName] = useState('')
  const [address, setAddress] = useState('')
  const [scope, setScope] = useState('')
  const [enabled, setEnabled] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const [testing, setTesting] = useState<string | null>(null)
  function open(rule: Rule | null) {
    setEditing(rule ?? 'new')
    setName(rule?.name ?? '')
    setAddress('')
    setScope(rule ? rule.project_id ?? 'all' : '')
    setEnabled(rule?.enabled ?? false)
    setError(false)
  }
  function close() { setEditing(null); setDeleting(null); setAddress(''); setError(false) }
  async function mutate(action: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError(false)
    try {
      await action()
      close()
      onChanged()
      await rules.reload()
    } catch { setError(true) } finally { setBusy(false) }
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!editing || !scope) return
    const selection = scope === 'all' ? { scope: 'all', project_id: null } as const : { scope: 'project', project_id: scope } as const
    const common = { ...selection, name: name.trim(), enabled }
    await mutate(() => editing === 'new'
      ? createPublishWebhookRule({ ...common, destination_url: address.trim() })
      : updatePublishWebhookRule(editing.id, { ...common, ...(address.trim() && { destination_url: address.trim() }) }))
  }
  async function send(id: string) {
    if (testing) return
    setTesting(id)
    setError(false)
    try { onQueued((await testPublishWebhookRule(id)).data.id) }
    catch { setError(true) } finally { setTesting(null) }
  }
  const projectOptions = (projects.data ?? []).map(p => ({ value: p.id, label: p.name }))
  if (scope && scope !== 'all' && !projectOptions.some(p => p.value === scope)) projectOptions.push({ value: scope, label: scope })
  return <section className="space-y-3" aria-labelledby="rules-heading">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 id="rules-heading">{t('webhooks.rules')}</h2>
      <Button variant="primary" onClick={() => open(null)}>{t('webhooks.add')}</Button>
    </div>
    {rules.status === 'error' ? <Alert variant="error">{t('webhooks.loadError')} <Button size="sm" onClick={rules.reload}>{t('webhooks.refresh')}</Button></Alert>
      : !rules.data ? <Spinner /> : rules.data.length === 0 ? <EmptyState title={t('webhooks.noRules')} /> :
      <><p className="text-sm text-muted-foreground">{t('webhooks.warning')}</p>
        <ul className="divide-y divide-border rounded-lg border border-border bg-card">{rules.data.map(r =>
          <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 p-3">
            <div className="min-w-0"><strong className="break-all">{r.name}</strong><Badge className="ml-2">{t(r.enabled ? 'webhooks.enabled' : 'webhooks.disabled')}</Badge>
              <div className="break-all text-sm text-muted-foreground">{r.destination_host} · {r.scope === 'all' ? t('webhooks.allProjects') : projectOptions.find(p => p.value === r.project_id)?.label ?? r.project_id}</div>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" disabled={!!testing} loading={testing === r.id} onClick={() => send(r.id)}>{t('webhooks.send')}</Button>
              <Button size="sm" onClick={() => open(r)}>{t('webhooks.edit')}</Button>
              <Button size="sm" variant="ghost" onClick={() => { setError(false); setDeleting(r) }}>{t('webhooks.remove')}</Button>
            </div>
          </li>)}</ul></>}
    {error && !editing && !deleting && <Alert variant="error">{t('webhooks.sendError')}</Alert>}
    {editing && <Modal open title={t(editing === 'new' ? 'webhooks.add' : 'webhooks.edit')} onClose={() => { if (!busy) close() }} footer={<>
      <Button disabled={busy} onClick={close}>{t('common.cancel')}</Button>
      <Button type="submit" form="rule-form" variant="primary" loading={busy} disabled={!name.trim() || !scope || (editing === 'new' && !address.trim())}>{t('common.save')}</Button>
    </>}>
      <form id="rule-form" onSubmit={submit} className="space-y-4">
        <Field label={t('webhooks.name')}><TextInput required maxLength={120} value={name} onChange={e => setName(e.target.value)} /></Field>
        <Field label={t('webhooks.address')} hint={editing !== 'new' ? t('webhooks.keep', { host: editing.destination_host }) : undefined}>
          <TextInput type="url" required={editing === 'new'} autoComplete="off" spellCheck={false} placeholder="https://…" value={address} onChange={e => setAddress(e.target.value)} />
        </Field>
        <Field label={t('webhooks.scope')}><Select aria-label={t('webhooks.scope')} value={scope} onValueChange={setScope}
          placeholder={t('webhooks.choose')} options={[{ value: 'all', label: t('webhooks.allProjects') }, ...projectOptions]} /></Field>
        {projects.status === 'error' && <Alert variant="warning">{t('webhooks.projectsError')} <Button size="sm" onClick={projects.reload}>{t('webhooks.refresh')}</Button></Alert>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} />{t('webhooks.enabled')}</label>
        {error && <Alert variant="error">{t('webhooks.saveError')}</Alert>}
      </form>
    </Modal>}
    <ConfirmDialog open={!!deleting} title={t('webhooks.remove')} confirmLabel={t('webhooks.remove')} loading={busy}
      onConfirm={() => { if (deleting) void mutate(() => deletePublishWebhookRule(deleting.id)) }} onCancel={close}>
      {t('webhooks.confirmRemove', { name: deleting?.name ?? '' })}
      {error && <span role="alert">{t('webhooks.removeError')}</span>}
    </ConfirmDialog>
  </section>
}
