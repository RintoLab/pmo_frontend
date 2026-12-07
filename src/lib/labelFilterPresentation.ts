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
