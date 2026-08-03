import { useMemo, useState } from 'react'
import { MessageSquare, Pencil, Plus, Trash2 } from 'lucide-react'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import { Field, TextInput } from '@/components/ui/field'
import { Modal } from '@/components/ui/modal'
import { usePiChat } from '@/hooks/PiChatProvider'
import { useI18n } from '@/i18n/context'
import { formatDateTime } from '@/lib/format'
import type { StoredPiSession } from '@/lib/piSessionRegistry'
import { cn } from '@/lib/utils'

export function SessionsPage() {
  const { t, locale } = useI18n()
  const chat = usePiChat()
  const {
    sessions,
    activeSessionId,
    createSession,
    switchSession,
    deleteSession,
    renameSession,
    setPanelOpen,
  } = chat

  const [renameTarget, setRenameTarget] = useState<StoredPiSession | null>(null)
  const [renameValue, setRenameValue] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<StoredPiSession | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const sorted = useMemo(
    () => [...sessions].sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions],
  )

  function openRename(session: StoredPiSession) {
    setRenameTarget(session)
    setRenameValue(session.title)
  }

  async function onCreate() {
    setBusyId('new')
    try {
      await createSession({ openPanel: true })
    } finally {
      setBusyId(null)
    }
  }

  async function onOpen(session: StoredPiSession) {
    setBusyId(session.id)
    try {
      await switchSession(session.id, { openPanel: true })
    } finally {
      setBusyId(null)
    }
  }

  async function onDelete() {
    if (!deleteTarget) return
    setBusyId(deleteTarget.id)
    try {
      await deleteSession(deleteTarget.id)
      setDeleteTarget(null)
    } finally {
      setBusyId(null)
    }
  }

  function onRenameSubmit(e: React.FormEvent) {
    e.preventDefault()
    if (!renameTarget) return
    renameSession(renameTarget.id, renameValue)
    setRenameTarget(null)
  }

  function titleOf(session: StoredPiSession) {
    return session.title.trim() || t('chat.session.untitled')
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('sessions.title')}
        description={t('sessions.desc')}
        actions={
          <Button
            variant="primary"
            loading={busyId === 'new'}
            onClick={() => void onCreate()}
          >
            <Plus className="size-4" />
            {t('sessions.new')}
          </Button>
        }
      />

      <Alert variant="info" title={t('sessions.noteTitle')}>
        {t('sessions.note')}
      </Alert>

      {sorted.length === 0 ? (
        <EmptyState
          title={t('sessions.emptyTitle')}
          description={t('sessions.emptyDesc')}
          action={
            <Button variant="primary" onClick={() => void onCreate()}>
              <Plus className="size-4" />
              {t('sessions.new')}
            </Button>
          }
        />
      ) : (
        <ul className="flex flex-col gap-2">
          {sorted.map((session) => {
            const active = session.id === activeSessionId
            return (
              <li
                key={session.id}
                className={cn(
                  'flex flex-col gap-3 rounded-2xl border border-border bg-card p-4 shadow-sm sm:flex-row sm:items-center',
                  active && 'border-primary/40 ring-2 ring-primary/15',
                )}
              >
                <button
                  type="button"
                  className="min-w-0 flex-1 cursor-pointer text-left"
                  onClick={() => void onOpen(session)}
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="font-serif text-[1.05rem] font-semibold text-heading">
                      {titleOf(session)}
                    </h2>
                    {active ? (
                      <Badge variant="accent">{t('sessions.badge.active')}</Badge>
                    ) : null}
                    {session.dead ? (
                      <Badge variant="muted">{t('sessions.badge.dead')}</Badge>
                    ) : null}
                  </div>
                  <p className="mt-1 line-clamp-2 text-[0.9rem] text-muted-foreground">
                    {session.preview || t('sessions.noPreview')}
                  </p>
                  <p className="mt-2 text-[0.78rem] text-muted-foreground">
                    {t('sessions.updatedAt', {
                      time: formatDateTime(new Date(session.updatedAt).toISOString(), locale),
                    })}
                    <span className="mx-1.5 text-border-strong">·</span>
                    <span className="font-mono text-[0.72rem] opacity-80">
                      {session.id.slice(0, 8)}
                    </span>
                  </p>
                </button>

                <div className="flex shrink-0 flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    loading={busyId === session.id}
                    onClick={() => void onOpen(session)}
                  >
                    <MessageSquare className="size-3.5" />
                    {t('sessions.open')}
                  </Button>
                  <Button size="sm" onClick={() => openRename(session)}>
                    <Pencil className="size-3.5" />
                    {t('sessions.rename')}
                  </Button>
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => setDeleteTarget(session)}
                  >
                    <Trash2 className="size-3.5" />
                    {t('common.delete')}
                  </Button>
                </div>
              </li>
            )
          })}
        </ul>
      )}

      <div className="flex justify-end">
        <Button
          variant="ghost"
          onClick={() => {
            setPanelOpen(true)
          }}
        >
          <MessageSquare className="size-4" />
          {t('sessions.openQuick')}
        </Button>
      </div>

      <Modal
        open={Boolean(renameTarget)}
        title={t('sessions.renameTitle')}
        onClose={() => setRenameTarget(null)}
        footer={
          <>
            <Button onClick={() => setRenameTarget(null)}>{t('common.cancel')}</Button>
            <Button variant="primary" form="session-rename-form" type="submit">
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="session-rename-form" onSubmit={onRenameSubmit} className="flex flex-col gap-3">
          <Field label={t('sessions.nameLabel')}>
            <TextInput
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              placeholder={t('sessions.namePlaceholder')}
              autoFocus
            />
          </Field>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={t('chat.session.deleteTitle')}
        confirmLabel={t('common.delete')}
        loading={Boolean(deleteTarget && busyId === deleteTarget.id)}
        onCancel={() => {
          if (!busyId) setDeleteTarget(null)
        }}
        onConfirm={() => void onDelete()}
      >
        {deleteTarget
          ? t('chat.session.deleteConfirm', { name: titleOf(deleteTarget) })
          : null}
      </ConfirmDialog>
    </div>
  )
}
