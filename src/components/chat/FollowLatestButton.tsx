import { ArrowDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'

export function FollowLatestButton({
  visible,
  onClick,
  compact = false,
  label,
}: {
  visible: boolean
  onClick: () => void
  /** 思考块等窄区域用：只显示箭头 */
  compact?: boolean
  /** 覆盖默认「回到最新消息」文案（aria/title 同步） */
  label?: string
}) {
  const t = useT()
  if (!visible) return null

  const text = label ?? t('chat.followLatest')

  return (
    <Button
      type="button"
      variant="secondary"
      size={compact ? 'icon' : 'sm'}
      className={
        compact
          ? 'absolute bottom-2 right-2 z-10 size-7 rounded-full border border-border bg-card/95 shadow-card backdrop-blur-sm'
          : 'absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-card/95 shadow-card backdrop-blur-sm'
      }
      onClick={onClick}
      aria-label={text}
      title={text}
    >
      <ArrowDown className="size-3.5" />
      {compact ? null : text}
    </Button>
  )
}
