import { useState, type ReactNode } from 'react'
import { BlockView } from '@/components/docs/BlockView'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { caseErrorText, useCaseCopy } from './casePresentation'

export function CaseMarkdown({ text }: { text: string }) {
  return <BlockView block={{ content: text }} renderLinks="case" />
}

export function CaseFold({ title, children }: { title: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  return <details className="rounded border p-3" onToggle={e => setOpen(e.currentTarget.open)}>
    <summary className="cursor-pointer font-medium">{title}</summary>
    {open && <div className="mt-2">{children}</div>}
  </details>
}

export function CaseReadError({ error, retry }: { error: unknown; retry?: () => void }) {
  const copy = useCaseCopy()
  return <Alert variant="warning">{caseErrorText(error, copy)} {retry &&
    <Button size="sm" variant="secondary" onClick={retry}>{copy('Reload', '重新加载')}</Button>}</Alert>
}
