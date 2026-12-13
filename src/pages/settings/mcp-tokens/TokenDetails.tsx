import type { ReactElement } from 'react'
import { Badge } from '@/components/ui/badge'
import { useI18n, useT } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type { McpCredential } from '@/api/mcpTokens'

const statusView = {
  active: { label: 'mcpTokens.active', variant: 'success' },
  actor_unavailable: { label: 'mcpTokens.actorUnavailable', variant: 'warning' },
  revoked: { label: 'mcpTokens.revoked', variant: 'muted' },
} as const

export function CapabilityKeys({ keys }: { keys: readonly string[] }) {
  const t = useT()
  return keys.length ? (
    <ul className="flex flex-wrap gap-1.5">
      {keys.map((key) => (
        <li key={key} className="min-w-0 max-w-full rounded-sm bg-muted px-1.5 py-0.5">
          <code className="[overflow-wrap:anywhere]">{key}</code>
        </li>
      ))}
    </ul>
  ) : <span className="text-muted-foreground">{t('mcpTokens.noGrants')}</span>
}

export interface TokenDetailsProps {
  credential: McpCredential
  avatar: ReactElement
}

export function TokenDetails({ credential, avatar }: TokenDetailsProps) {
  const { t, locale } = useI18n()
  const status = statusView[credential.status]
  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 items-center gap-2">
          {avatar}
          <h3 className="min-w-0 font-sans text-sm font-semibold [overflow-wrap:anywhere]">{credential.actor.name}</h3>
        </div>
        <Badge variant={status.variant}>{t(status.label)}</Badge>
      </div>
      <dl className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-muted-foreground">
        <div className="min-w-0">
          <dt className="inline mr-1">{t('mcpTokens.publicId')}</dt>
          <dd className="inline"><code className="[overflow-wrap:anywhere]">{credential.id}</code></dd>
        </div>
        <div>
          <dt className="inline mr-1">{t('mcpTokens.issuedAt')}</dt>
          <dd className="inline"><time dateTime={credential.issued_at}>{formatDateTime(credential.issued_at, locale)}</time></dd>
        </div>
        {credential.revoked_at && (
          <div>
            <dt className="inline mr-1">{t('mcpTokens.revokedAt')}</dt>
            <dd className="inline"><time dateTime={credential.revoked_at}>{formatDateTime(credential.revoked_at, locale)}</time></dd>
          </div>
        )}
      </dl>
    </>
  )
}
