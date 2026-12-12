import type { Label } from '@/api/labels'

export function orderedLabels(rows: Label[], locale: string) {
  return [...rows].sort((a, b) => a.name.localeCompare(b.name, locale) || a.position - b.position ||
    a.value.localeCompare(b.value, locale) || a.id.localeCompare(b.id))
}

// Missing IDs stay in the query until explicitly removed, even if a name is reused.
export function selectedLabels(rows: Label[], ids: string[], locale: string) {
  const selected = new Set(ids)
  const known = orderedLabels(rows.filter(row => selected.delete(row.id)), locale)
  return [...known, ...Array.from(selected, id => ({ id, name: '', value: '' }))]
}

const keyColors = [
  'bg-primary/10 text-primary',
  'bg-warning/10 text-warning',
  'bg-secondary text-secondary-foreground',
  'bg-accent text-accent-foreground',
  'bg-muted text-muted-foreground',
]

export function labelFilterPresentation(name: string, value: string) {
  const hash = Array.from(name).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) >>> 0, 0)
  return {
    caption: name ? `${name}: ${value}` : value,
    colorClass: keyColors[hash % keyColors.length],
  }
}
