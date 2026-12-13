import { Bot, CircleDashed, User } from 'lucide-react'
import { useState } from 'react'
import { cn } from '@/lib/utils'

export function ActorAvatar({ kind, url, className }: {
  kind: 'human' | 'agent' | null
  url?: string | null
  className: string
}) {
  const Icon = kind === 'human' ? User : kind === 'agent' ? Bot : CircleDashed
  const src = url?.trim()
  const [failedSrc, setFailedSrc] = useState<string | null>(null)
  return (
    <span aria-hidden="true" className={cn('inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full bg-muted text-muted-foreground', className)}>
      {src && src !== failedSrc ? (
        <img key={src} src={src} alt="" referrerPolicy="no-referrer" className="size-full object-cover"
          onError={() => setFailedSrc(src)} />
      ) : <Icon aria-hidden className="size-4" />}
    </span>
  )
}
