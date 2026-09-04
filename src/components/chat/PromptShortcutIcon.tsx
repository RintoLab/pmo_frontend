import { Sparkles } from 'lucide-react'
import { PROMPT_SHORTCUT_ICONS } from '@/components/chat/promptShortcutIcons'

export function PromptShortcutIcon({
  name,
  className,
}: {
  name: string | null
  className?: string
}) {
  const Icon = (name && PROMPT_SHORTCUT_ICONS[name]) || Sparkles
  return <Icon className={className} aria-hidden />
}
