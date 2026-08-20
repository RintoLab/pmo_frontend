import { ArrowDown } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useT } from '@/i18n/context'

export function FollowLatestButton({
  visible,
  onClick,
}: {
  visible: boolean
  onClick: () => void
}) {
  const t = useT()
  if (!visible) return null

  return (
    <Button
      type="button"
      variant="secondary"
      size="sm"
      className="absolute bottom-3 left-1/2 z-10 -translate-x-1/2 rounded-full border border-border bg-card/95 shadow-card backdrop-blur-sm"
      onClick={onClick}
      aria-label={t('chat.followLatest')}
      title={t('chat.followLatest')}
    >
      <ArrowDown className="size-3.5" />
      {t('chat.followLatest')}
    </Button>
  )
}
