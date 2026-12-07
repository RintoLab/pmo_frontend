import { useState } from 'react'
import { useI18n } from '@/i18n/context'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { todayIso } from '@/lib/date'
import type { DateTarget } from './planningActions'

export function DateDialog({ target, onClose, onChoose }: { target: DateTarget; onClose: () => void; onChoose: (date: string) => void }) {
  const { t } = useI18n()
  const [date, setDate] = useState(() => target.currentDay ?? todayIso())
  return <Dialog open onOpenChange={open => { if (!open) onClose() }}><DialogContent>
    <DialogHeader>
      <DialogTitle>{t(target.kind === 'move' ? 'planning.reschedule' : 'planning.pickTask')}</DialogTitle>
      <DialogDescription>{target.title} · {t('planning.earliestDateHint')}</DialogDescription>
    </DialogHeader>
    <form onSubmit={e => { e.preventDefault(); onChoose(date) }}>
      <DialogBody><Input autoFocus aria-label={t('planning.earliestDate')} type="date" required value={date} onChange={e => setDate(e.target.value)} /></DialogBody>
      <DialogFooter><Button type="button" onClick={onClose}>{t('common.cancel')}</Button><Button type="submit" disabled={!date}>{t('common.confirm')}</Button></DialogFooter>
    </form>
  </DialogContent></Dialog>
}
