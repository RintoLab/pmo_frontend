import { useState } from 'react'
import { PageHeader } from '@/components/PageHeader'
import WebhookDeliveries from '@/components/settings/WebhookDeliveries'
import WebhookRules from '@/components/settings/WebhookRules'
import { useT } from '@/i18n/context'

export function PublishWebhooksPage() {
  const t = useT()
  const [queuedId, setQueuedId] = useState<string | null>(null)
  const [revision, setRevision] = useState(0)

  return (
    <div className="space-y-8">
      <PageHeader title={t('nav.publishWebhooks')} description={t('webhooks.description')} />
      <WebhookRules onQueued={setQueuedId} onChanged={() => setRevision(value => value + 1)} />
      <WebhookDeliveries queuedId={queuedId} revision={revision} />
    </div>
  )
}
