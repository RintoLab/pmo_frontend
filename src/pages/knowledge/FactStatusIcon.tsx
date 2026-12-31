import { FileCheck2, FileClock } from 'lucide-react'

export function FactStatusIcon({ pending, size = 21 }: { pending: boolean; size?: number }) {
  return pending
    ? <FileClock aria-hidden size={size} strokeWidth={1.8} className="text-[color-mix(in_srgb,var(--color-indigo-500)_80%,var(--text-h))]" />
    : <FileCheck2 aria-hidden size={size} strokeWidth={1.8} className="text-[color-mix(in_srgb,var(--color-slate-500)_75%,var(--text-muted))]" />
}
