import { RefreshCw } from 'lucide-react'
import { listPromptShortcuts } from '@/api/promptShortcuts'
import { PromptShortcutIcon } from '@/components/chat/PromptShortcutIcon'
import { Button } from '@/components/ui/button'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { shownPromptShortcuts } from '@/lib/promptShortcuts'

/** Uses the same editable prompts as the chat composer; no preset keys or labels in UI logic. */
export function RequirementQuickActions({ disabled, onLaunch }: { disabled: boolean; onLaunch: (prompt: string) => void }) {
  const { t } = useI18n()
  const query = useAsync(async (signal) => (await listPromptShortcuts(signal)).data, [])
  if (query.error) return <Button variant="ghost" size="icon" title={t('requirements.workflow.retry')} aria-label={t('requirements.workflow.retry')} onClick={() => void query.reload()}><RefreshCw aria-hidden className="size-4" /></Button>
  const shortcuts = shownPromptShortcuts(query.data ?? [], [{ type: 'requirement' }])
  return <div className="flex flex-wrap items-center gap-0.5" role="group" aria-label={t('requirements.workflow.actions')}>
    {shortcuts.map((shortcut) => <Button key={shortcut.id} variant="ghost" size="icon" disabled={disabled}
      title={shortcut.label} aria-label={shortcut.label} onClick={() => onLaunch(shortcut.prompt)}>
      <PromptShortcutIcon name={shortcut.icon} className="size-4" />
    </Button>)}
  </div>
}
