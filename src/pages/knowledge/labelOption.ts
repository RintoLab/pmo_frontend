import type { HabitLabel } from '@/api/knowledge'

export function labelOption({ id, name, value }: HabitLabel) {
  return { value: id, label: `${name}=${value}` }
}
