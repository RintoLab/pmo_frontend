import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

export function UiRequestPanel({
  requests,
  onAnswer,
}: {
  requests: PiUiRequest[]
  onAnswer: (payload: PiAnswerPayload) => unknown
}) {
  if (requests.length === 0) return null

  return (
    <div className="flex flex-col gap-2 border-t border-border bg-muted/30 px-3 py-2.5">
      {requests.map((req) => (
        <UiRequestCard key={req.id} request={req} onAnswer={onAnswer} />
      ))}
    </div>
  )
}

function UiRequestCard({
  request,
  onAnswer,
}: {
  request: PiUiRequest
  onAnswer: (payload: PiAnswerPayload) => unknown
}) {
  const t = useT()
  const [submitting, setSubmitting] = useState(false)
  const [inputValue, setInputValue] = useState(
    request.method === 'editor' ? (request.prefill ?? '') : '',
  )
  const [selected, setSelected] = useState<string | null>(null)

  async function respond(payload: PiAnswerPayload) {
    setSubmitting(true)
    try {
      await onAnswer(payload)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <div className="mb-1 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
        {t('chat.uiRequest.badge')}
      </div>
      <h3 className="font-serif text-[1rem] font-semibold text-heading">{request.title}</h3>

      {request.method === 'confirm' ? (
        <>
          <p className="mt-1.5 text-[0.9rem] leading-relaxed text-muted-foreground">
            {request.message}
          </p>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => void respond({ ui_id: request.id, cancelled: true })}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => void respond({ ui_id: request.id, confirmed: false })}
            >
              {t('chat.uiRequest.no')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={submitting}
              loading={submitting}
              onClick={() => void respond({ ui_id: request.id, confirmed: true })}
            >
              {t('chat.uiRequest.yes')}
            </Button>
          </div>
        </>
      ) : null}

      {request.method === 'select' ? (
        <>
          <div className="mt-2.5 flex flex-col gap-1.5">
            {request.options.map((option) => (
              <button
                key={option}
                type="button"
                disabled={submitting}
                onClick={() => setSelected(option)}
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-2 text-left text-[0.9rem] transition-colors',
                  selected === option
                    ? 'border-primary bg-primary-soft font-medium text-primary'
                    : 'border-border bg-background text-card-foreground hover:bg-muted',
                )}
              >
                {option}
              </button>
            ))}
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => void respond({ ui_id: request.id, cancelled: true })}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={submitting || !selected}
              loading={submitting}
              onClick={() => {
                if (!selected) return
                void respond({ ui_id: request.id, value: selected })
              }}
            >
              {t('common.confirm')}
            </Button>
          </div>
        </>
      ) : null}

      {request.method === 'input' ? (
        <>
          <div className="mt-2.5">
            <Input
              value={inputValue}
              disabled={submitting}
              placeholder={request.placeholder ?? t('chat.uiRequest.inputPlaceholder')}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing && inputValue.trim()) {
                  e.preventDefault()
                  void respond({ ui_id: request.id, value: inputValue })
                }
              }}
            />
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => void respond({ ui_id: request.id, cancelled: true })}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={submitting || !inputValue.trim()}
              loading={submitting}
              onClick={() => void respond({ ui_id: request.id, value: inputValue })}
            >
              {t('common.confirm')}
            </Button>
          </div>
        </>
      ) : null}

      {request.method === 'editor' ? (
        <>
          <div className="mt-2.5">
            <Textarea
              value={inputValue}
              disabled={submitting}
              rows={5}
              placeholder={t('chat.uiRequest.editorPlaceholder')}
              onChange={(e) => setInputValue(e.target.value)}
              className="min-h-28"
            />
          </div>
          <div className="mt-3 flex flex-wrap justify-end gap-2">
            <Button
              size="sm"
              disabled={submitting}
              onClick={() => void respond({ ui_id: request.id, cancelled: true })}
            >
              {t('common.cancel')}
            </Button>
            <Button
              size="sm"
              variant="primary"
              disabled={submitting}
              loading={submitting}
              onClick={() => void respond({ ui_id: request.id, value: inputValue })}
            >
              {t('common.confirm')}
            </Button>
          </div>
        </>
      ) : null}
    </div>
  )
}
