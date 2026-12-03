import type { LibraryLabel } from '@/api/knowledge'

export function labelOption({ id, name, value }: LibraryLabel) {
  return { value: id, label: `${name}=${value}` }
}
