import { useId, useRef, useState } from 'react'
import { UiRequestMarkdown } from '@/components/chat/UiRequestMarkdown'
import { InlineMarkdown } from '@/components/docs/InlineMarkdown'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { useT } from '@/i18n/context'
import { cn } from '@/lib/utils'
import { piCustomAnswerOption } from '@/lib/piCustomAnswer'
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
  const titleId = useId()
  const [submitting, setSubmitting] = useState(false)
  const submittingRef = useRef(false)
  const [inputValue, setInputValue] = useState(
    request.method === 'editor' || request.method === 'input' ? (request.prefill ?? '') : '',
  )
  const [selected, setSelected] = useState<string | null>(null)
  const customOption = piCustomAnswerOption(request)
  const isCustom = customOption !== null && selected === customOption.option
  const restoredDraft = request.method === 'input' && request.prefill !== undefined
  const AnswerInput = restoredDraft ? Textarea : Input

  async function respond(payload: PiAnswerPayload) {
    if (submittingRef.current) return
    submittingRef.current = true
    setSubmitting(true)
    try {
      await onAnswer(payload)
    } finally {
      submittingRef.current = false
      setSubmitting(false)
    }
  }

  return (
    <div className="rounded-xl border border-border bg-card p-3 shadow-sm">
      <div className="mb-1 text-[0.72rem] font-semibold tracking-wide text-muted-foreground uppercase">
        {t('chat.uiRequest.badge')}
      </div>
      <UiRequestMarkdown id={titleId} text={request.title} className="text-heading" />

      {request.method === 'confirm' ? (
        <>
          <UiRequestMarkdown text={request.message} className="mt-1.5 text-muted-foreground" />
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
                aria-pressed={selected === option}
                onClick={() => setSelected(option)}
                className={cn(
                  'cursor-pointer rounded-lg border px-3 py-2 text-left text-[0.9rem] transition-colors',
                  selected === option
                    ? 'border-primary bg-primary-soft font-medium text-primary'
                    : 'border-border bg-background text-card-foreground hover:bg-muted',
                )}
              >
                <span className="whitespace-pre-wrap break-words">
                  <InlineMarkdown text={option} renderLinks={false} />
                </span>
              </button>
            ))}
          </div>
          {isCustom ? (
            <div className="mt-2.5">
              <Textarea
                autoFocus
                aria-label={t('chat.uiRequest.customAnswer')}
                placeholder={t('chat.uiRequest.customAnswerPlaceholder')}
                value={inputValue}
                onChange={(e) => setInputValue(e.target.value)}
                disabled={submitting}
                rows={3}
              />
            </div>
          ) : null}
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
              disabled={submitting || !selected || (isCustom && !inputValue.trim())}
              loading={submitting}
              onClick={() => {
                if (!selected || (isCustom && !inputValue.trim())) return
                void respond({
                  ui_id: request.id,
                  value: selected,
                  ...(isCustom ? { customAnswer: inputValue } : {}),
                })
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
            <AnswerInput
              autoFocus={restoredDraft}
              aria-labelledby={titleId}
              value={inputValue}
              disabled={submitting}
              placeholder={request.placeholder ?? t('chat.uiRequest.inputPlaceholder')}
              onChange={(e) => setInputValue(e.target.value)}
              onKeyDown={(e) => {
                if (!restoredDraft && e.key === 'Enter' && !e.nativeEvent.isComposing && inputValue.trim()) {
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
