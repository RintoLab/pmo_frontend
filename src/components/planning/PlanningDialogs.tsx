import { useRef, useState } from 'react'
import type { Task } from '@/types/tasks'
import { useI18n } from '@/i18n/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { todayIso } from '@/lib/date'
import { removalScope, type DateTarget } from './planningActions'

export function DateDialog({ target, onClose, onChoose }: { target: DateTarget; onClose: () => void; onChoose: (date: string) => void }) {
  const { t } = useI18n()
  const [date, setDate] = useState(todayIso)
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent>
    <DialogHeader><DialogTitle>{t(target.kind === 'task' ? 'planning.pickTask' : 'planning.pickGroup')}</DialogTitle><DialogDescription>{target.title}</DialogDescription></DialogHeader>
    <form onSubmit={e => { e.preventDefault(); onChoose(date) }}>
      <DialogBody><Input autoFocus aria-label={t('planning.pickTask')} type="date" required value={date} onChange={e => setDate(e.target.value)} /></DialogBody>
      <DialogFooter><Button type="button" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" disabled={!date}>{t('common.confirm')}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>
}

export function RemoveDialog({ clicked, scheduled, requirementTitle, onClose, onConfirm }: {
  clicked: Task; scheduled: Task[]; requirementTitle?: string; onClose: () => void; onConfirm: (tasks: Task[]) => void
}) {
  const { t } = useI18n()
  const cancel = useRef<HTMLButtonElement>(null)
  const [ids, setIds] = useState([clicked.id])
  const rows = removalScope(clicked, scheduled)
  const selected = rows.filter(row => ids.includes(row.id))
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent onOpenAutoFocus={event => { event.preventDefault(); cancel.current?.focus() }}>
    <DialogHeader><DialogTitle>{t('planning.removeTitle')}</DialogTitle><DialogDescription>{t('planning.removeScope')}</DialogDescription></DialogHeader>
    <DialogBody><div className="mb-2 flex items-center justify-between gap-2"><strong>{requirementTitle ?? clicked.title}</strong>
      {rows.length > 1 && <Button size="sm" onClick={() => setIds(rows.map(row => row.id))}>{t('planning.selectAll')}</Button>}</div>
      <p className="mb-1 text-xs text-muted-foreground">{t('planning.directCount', { n: rows.length })}</p>
      {rows.map(task => <label key={task.id} className="flex items-center gap-2 border-t border-border py-2"><input type="checkbox" checked={ids.includes(task.id)} onChange={e => setIds(e.target.checked ? [...ids, task.id] : ids.filter(id => id !== task.id))} /><span className="min-w-0 flex-1 break-words">{task.title}</span><time>{task.planned_start_on}</time></label>)}
    </DialogBody><DialogFooter><Button ref={cancel} onClick={onClose}>{t('common.cancel')}</Button><Button disabled={!selected.length} onClick={() => onConfirm(selected)}>{t('planning.removeCount', { n: selected.length })}</Button></DialogFooter>
  </DialogContent></Dialog>
}
