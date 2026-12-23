import { useRef, useState } from 'react'
import { MessageSquare } from 'lucide-react'
import { listActors } from '@/api/actors'
import { ApiError } from '@/api/errors'
import { requestResourceExploration, type KnowledgeKind } from '@/api/knowledge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { useFlash } from '@/components/ui/flashContext'
import { useAsync } from '@/hooks/useAsync'
import { useT } from '@/i18n/context'
import { KnowledgeError, KnowledgeLoading } from './KnowledgeUI'

export function ResourceExploration({ kind, id, label, available, revalidate }: {
  kind: KnowledgeKind; id: string; label: string; available: boolean; revalidate?: () => Promise<boolean>
}) {
  const t = useT()
  const flash = useFlash()
  const [open, setOpen] = useState(false)
  // Preserve keys across dismissal, revision changes and retries for ambiguous responses.
  const requests = useRef(new Map<string, string>())
  const running = useRef(false)
  return (
    <Dialog open={open} onOpenChange={next => { if (!running.current) setOpen(next) }}>
      {available && <DialogTrigger asChild>
        <Button className="w-full" size="sm" aria-haspopup="dialog"><MessageSquare aria-hidden />{t('knowledge.review.explore')}</Button>
      </DialogTrigger>}
      {open && <ExplorationForm label={label} available={available} onCancel={() => setOpen(false)}
        submit={async (actorId, guidance) => {
          if (!available || running.current) return
          running.current = true
          const fingerprint = JSON.stringify([actorId, guidance])
          try {
            if (revalidate && !await revalidate()) throw new ApiError({ status: 409, code: 'knowledge_read_changed', message: t('knowledge.c.changed') })
            const requestId = requests.current.get(fingerprint) ?? crypto.randomUUID()
            requests.current.set(fingerprint, requestId)
            await requestResourceExploration(kind, id, requestId, actorId, guidance)
            requests.current.delete(fingerprint)
            setOpen(false)
            flash.success(t('knowledge.explore.submitted'))
          } catch (error) {
            // A rejected client input may be corrected. Transport and server failures can
            // leave a submitted request behind, so retry the identical body with its old ID.
            if (error instanceof ApiError && error.status >= 400 && error.status < 500) requests.current.delete(fingerprint)
            throw error
          } finally {
            running.current = false
          }
        }} />}
    </Dialog>
  )
}

function ExplorationForm({ label, available, onCancel, submit }: {
  label: string; available: boolean; onCancel: () => void; submit: (actorId: string, guidance: string) => Promise<void>
}) {
  const t = useT()
  const [actor, setActor] = useState('')
  const [guidance, setGuidance] = useState(() => t('knowledge.explore.defaultGuidance'))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<ApiError | null>(null)
  const actors = useAsync(async signal => (await listActors(signal)).data.filter(item => item.source === 'multica' && item.enabled === true), [])
  const tooLong = new TextEncoder().encode(guidance).length > 8192
  const valid = available && !busy && !tooLong && !!guidance.trim() && actors.status === 'success' && actors.data.some(item => item.id === actor)

  return (
    <DialogContent showClose={false} className="max-w-[420px]" onEscapeKeyDown={event => { if (busy) event.preventDefault() }}>
      <DialogHeader>
        <DialogTitle className="text-xl">{t('knowledge.review.explore')}</DialogTitle>
        <DialogDescription className="[overflow-wrap:anywhere]">{label}</DialogDescription>
      </DialogHeader>
      <form className="flex min-h-0 flex-col" onSubmit={async event => {
        event.preventDefault()
        if (!valid) return
        setBusy(true)
        setError(null)
        try {
          await submit(actor, guidance)
        } catch (cause) {
          setError(cause instanceof ApiError ? cause : new ApiError({ status: 0, code: 'unknown', message: t('knowledge.explore.failed') }))
          if (cause instanceof ApiError && cause.code === 'ineligible_exploration_actor') await actors.reload()
        } finally { setBusy(false) }
      }}>
        <DialogBody className="space-y-3">
          <label className="block space-y-1.5">
            <span>{t('knowledge.explore.actor')}</span>
            <select required value={actor} disabled={busy || actors.status !== 'success'} onChange={event => setActor(event.target.value)}
              className="block h-10 w-full rounded border border-input bg-card px-2 text-sm focus-visible:outline-2 focus-visible:outline-ring">
              <option value="">{t('knowledge.explore.choose')}</option>
              {actors.status === 'success' && actors.data.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </label>
          {actors.status === 'loading' && <KnowledgeLoading />}
          {actors.status === 'error' && <KnowledgeError error={actors.error} retry={actors.reload} />}
          {actors.status === 'success' && actors.data.length === 0 && <p className="m-0 text-muted-foreground">{t('knowledge.explore.empty')}</p>}
          <label className="block space-y-1.5">
            <span>{t('knowledge.explore.guidance')}</span>
            <textarea required value={guidance} disabled={busy} onChange={event => setGuidance(event.target.value)}
              aria-invalid={tooLong} aria-describedby="knowledge-exploration-hint"
              className="block min-h-28 w-full resize-y rounded border border-input bg-card p-2 text-sm focus-visible:outline-2 focus-visible:outline-ring" />
          </label>
          <p id="knowledge-exploration-hint" className="m-0 text-sm text-muted-foreground">{t('knowledge.explore.hint')}</p>
          {tooLong && <p className="m-0 text-danger" role="alert">{t('knowledge.explore.tooLong')}</p>}
          {error && <KnowledgeError error={error} />}
        </DialogBody>
        <DialogFooter className="flex-wrap border-t-0">
          <Button type="button" size="sm" disabled={busy} onClick={onCancel}>{t('common.cancel')}</Button>
          <Button type="submit" size="sm" variant="primary" loading={busy} disabled={!valid}>{t('knowledge.explore.submit')}</Button>
        </DialogFooter>
      </form>
    </DialogContent>
  )
}
