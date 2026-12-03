import { useEffect, useMemo, useState } from 'react'
import { ChevronDown, CircleAlert, ListFilter, Plus, Save, Trash2 } from 'lucide-react'
import {
  createPromptShortcut,
  deletePromptShortcut,
  listPromptShortcuts,
  updatePromptShortcut,
} from '@/api/promptShortcuts'
import { ApiError } from '@/api/errors'
import { PromptShortcutIcon } from '@/components/chat/PromptShortcutIcon'
import { PROMPT_SHORTCUT_ICON_NAMES } from '@/components/chat/promptShortcutIcons'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { ConfirmDialog } from '@/components/ui/confirm-dialog'
import { EmptyState } from '@/components/ui/empty-state'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import { useI18n } from '@/i18n/context'
import { diffLines } from '@/lib/lineDiff'
import { cn } from '@/lib/utils'
import type {
  PromptShortcut,
  PromptShortcutResourceType,
} from '@/types/promptShortcuts'

type FormState = {
  resource_type: '' | PromptShortcutResourceType
  label: string
  icon: string
  prompt: string
}

type ShortcutFilter = 'all' | FormState['resource_type']

const RESOURCE_TYPES: PromptShortcutResourceType[] = [
  'annotation',
  'attachment',
  'block',
  'document',
  'project',
  'proposal',
  'requirement',
  'task',
]

const EMPTY_FORM: FormState = {
  resource_type: '',
  label: '',
  icon: '',
  prompt: '',
}

function formFor(shortcut: PromptShortcut): FormState {
  return {
    resource_type: shortcut.resource_type ?? '',
    label: shortcut.label,
    icon: shortcut.icon ?? '',
    prompt: shortcut.prompt,
  }
}

export function PromptShortcutsPage() {
  const { t } = useI18n()
  const flash = useFlash()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listPromptShortcuts(signal)).data,
    [],
  )
  const [shortcuts, setShortcuts] = useState<PromptShortcut[] | null>(null)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState<FormState>(EMPTY_FORM)
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [deleting, setDeleting] = useState<PromptShortcut | null>(null)
  const [deletingBusy, setDeletingBusy] = useState(false)
  const [diffOpen, setDiffOpen] = useState(false)
  const [filter, setFilter] = useState<ShortcutFilter>('all')

  useEffect(() => {
    if (!data) return
    setShortcuts(data)
    setSelectedId((current) => (
      current && data.some((shortcut) => shortcut.id === current)
        ? current
        : data[0]?.id ?? null
    ))
  }, [data])

  const selected = useMemo(
    () => shortcuts?.find((shortcut) => shortcut.id === selectedId) ?? null,
    [selectedId, shortcuts],
  )

  useEffect(() => {
    if (creating || !selected) return
    setForm(formFor(selected))
    setFormError(null)
    setDiffOpen(false)
  }, [creating, selected])

  const availableResourceTypes = useMemo(() => (
    [...new Set((shortcuts ?? []).map((shortcut) => shortcut.resource_type ?? ''))].sort()
  ), [shortcuts])

  useEffect(() => {
    if (filter !== 'all' && !availableResourceTypes.includes(filter)) {
      setFilter('all')
    }
  }, [availableResourceTypes, filter])

  const visibleShortcuts = useMemo(() => {
    return (shortcuts ?? []).filter((shortcut) => (
      filter === 'all' || (shortcut.resource_type ?? '') === filter
    ))
  }, [filter, shortcuts])

  const filterLabel = filter === 'all'
    ? t('promptShortcuts.filterAll')
    : filter || t('promptShortcuts.noReference')
  const hasDefaultDiff = selected?.default_prompt != null
    && form.prompt !== selected.default_prompt
  const dirty = creating
    ? true
    : selected != null && (
      form.resource_type !== (selected.resource_type ?? '')
      || form.label !== selected.label
      || form.icon !== (selected.icon ?? '')
      || form.prompt !== selected.prompt
    )

  function openCreate(resourceType: FormState['resource_type']) {
    setCreating(true)
    setSelectedId(null)
    setForm({ ...EMPTY_FORM, resource_type: resourceType })
    setFormError(null)
    setDiffOpen(false)
  }

  function selectShortcut(shortcut: PromptShortcut) {
    setCreating(false)
    setSelectedId(shortcut.id)
  }

  function replaceShortcut(updated: PromptShortcut) {
    setShortcuts((current) => (
      current?.map((shortcut) => shortcut.id === updated.id ? updated : shortcut) ?? [updated]
    ))
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    setSubmitting(true)
    setFormError(null)
    const input = {
      resource_type: form.resource_type || null,
      label: form.label.trim(),
      icon: form.icon.trim() || null,
      prompt: form.prompt,
    }
    try {
      if (creating) {
        const response = await createPromptShortcut(input)
        setShortcuts((current) => [...(current ?? []), response.data])
        setCreating(false)
        setSelectedId(response.data.id)
        flash.success(t('promptShortcuts.created'))
      } else if (selected) {
        const response = await updatePromptShortcut(selected.id, input)
        replaceShortcut(response.data)
        flash.success(t('promptShortcuts.updated'))
      }
    } catch (caught) {
      if (caught instanceof ApiError && (caught.isValidation || Object.keys(caught.fieldErrors).length > 0)) {
        setFormError(caught)
      } else {
        flash.error(caught instanceof ApiError ? caught.summary : t('common.saveFailed'))
      }
    } finally {
      setSubmitting(false)
    }
  }

  async function confirmDelete() {
    if (!deleting) return
    setDeletingBusy(true)
    try {
      await deletePromptShortcut(deleting.id)
      const remaining = (shortcuts ?? []).filter((item) => item.id !== deleting.id)
      setShortcuts(remaining)
      if (selectedId === deleting.id) setSelectedId(remaining[0]?.id ?? null)
      setDeleting(null)
      flash.success(t('promptShortcuts.deleted'))
    } catch (caught) {
      setDeleting(null)
      flash.error(caught instanceof ApiError ? caught.summary : t('common.deleteFailed'))
    } finally {
      setDeletingBusy(false)
    }
  }

  const showWorkbench = shortcuts !== null && (shortcuts.length > 0 || creating)

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('promptShortcuts.title')}
        description={t('promptShortcuts.editorDesc')}
        actions={<NewPromptButton onSelect={openCreate} />}
      />

      {error ? (
        <Alert variant="error" title={t('common.loadFailed')}>
          {error.summary}
          <div className="mt-2">
            <Button size="sm" onClick={() => void reload()}>
              {t('common.retry')}
            </Button>
          </div>
        </Alert>
      ) : null}

      {status === 'loading' && !shortcuts ? <Spinner /> : null}

      {shortcuts?.length === 0 && !creating ? (
        <EmptyState
          title={t('promptShortcuts.emptyTitle')}
          description={t('promptShortcuts.emptyDesc')}
          action={<NewPromptButton onSelect={openCreate} />}
        />
      ) : null}

      {showWorkbench ? (
        <div className="grid min-h-[590px] overflow-hidden rounded-xl border border-border bg-card shadow-card lg:grid-cols-[270px_minmax(0,1fr)]">
          <aside className="flex min-h-0 flex-col border-b border-border bg-muted/25 lg:border-r lg:border-b-0">
            <div className="flex h-16 shrink-0 items-center border-b border-border px-3">
              <div className="flex min-w-0 flex-1 items-center rounded-full border border-input bg-card transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15">
                <DropdownMenu modal={false}>
                  <DropdownMenuTrigger asChild>
                    <button
                      type="button"
                      className="flex h-9 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-full px-3 text-[0.86rem] outline-none hover:bg-muted-hover focus-visible:bg-muted-hover"
                      aria-label={`${t('promptShortcuts.filterType')}: ${filterLabel}`}
                    >
                      <ListFilter className="size-4 shrink-0 text-primary" />
                      <span className="min-w-0 flex-1 truncate text-left font-semibold text-heading uppercase">
                        {filterLabel}
                      </span>
                      <span className="text-xs text-muted-foreground tabular-nums">
                        {visibleShortcuts.length}
                      </span>
                      <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="max-h-[var(--radix-dropdown-menu-content-available-height)] w-60 overflow-y-auto rounded-xl"
                  >
                    <DropdownMenuLabel>{t('promptShortcuts.filterType')}</DropdownMenuLabel>
                    <DropdownMenuRadioGroup className="uppercase" value={filter} onValueChange={(value) => setFilter(value as ShortcutFilter)}>
                      <DropdownMenuRadioItem value="all">
                        {t('promptShortcuts.filterAll')}
                      </DropdownMenuRadioItem>
                      {availableResourceTypes.map((type) => (
                        <DropdownMenuRadioItem key={type} value={type}>
                          {type ? (
                            <span className="font-mono text-[0.8rem]">{type}</span>
                          ) : t('promptShortcuts.noReference')}
                        </DropdownMenuRadioItem>
                      ))}
                    </DropdownMenuRadioGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
            <nav
              className="max-h-64 min-h-0 flex-1 overflow-y-auto p-1.5 lg:max-h-none"
              aria-label={t('promptShortcuts.listLabel')}
            >
              {visibleShortcuts.map((shortcut) => (
                <button
                  key={shortcut.id}
                  type="button"
                  aria-current={!creating && selectedId === shortcut.id ? 'true' : undefined}
                  className={cn(
                    'relative flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2.5 text-left transition-colors hover:bg-muted-hover',
                    !creating && selectedId === shortcut.id && 'bg-primary-soft hover:bg-primary-soft',
                  )}
                  onClick={() => selectShortcut(shortcut)}
                >
                  <span className="grid size-8 shrink-0 place-items-center rounded-full bg-primary-soft text-primary">
                    <PromptShortcutIcon name={shortcut.icon} className="size-4" />
                  </span>
                  <span className="min-w-0">
                    <span className="block truncate text-[0.86rem] font-semibold text-heading">
                      {shortcut.label}
                    </span>
                    <span className="mt-0.5 block truncate font-mono text-[0.72rem] text-muted-foreground uppercase">
                      {shortcut.resource_type ?? t('promptShortcuts.noReference')}
                    </span>
                  </span>
                </button>
              ))}
              {visibleShortcuts.length === 0 ? (
                <p className="px-3 py-8 text-center text-[0.82rem] text-muted-foreground">
                  {t('promptShortcuts.noMatches')}
                </p>
              ) : null}
            </nav>
          </aside>

          {creating || selected ? (
            <form className="flex min-h-[560px] min-w-0 flex-col" onSubmit={onSubmit}>
              <div className="flex h-16 shrink-0 items-center gap-3 border-b border-border px-4">
                <div className="flex min-w-0 flex-1 items-center rounded-full border border-input bg-card pl-1 transition-colors focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/15">
                  <DropdownMenu modal={false}>
                    <DropdownMenuTrigger asChild>
                      <button
                        type="button"
                        className="grid size-8 shrink-0 cursor-pointer place-items-center rounded-full text-primary outline-none hover:bg-primary-soft focus-visible:bg-primary-soft"
                        aria-label={t('promptShortcuts.icon')}
                        title={t('promptShortcuts.icon')}
                      >
                        <PromptShortcutIcon name={form.icon || null} className="size-4" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent
                      align="start"
                      className="grid max-h-64 min-w-0 grid-cols-5 gap-1 overflow-y-auto rounded-xl p-1.5"
                    >
                      {PROMPT_SHORTCUT_ICON_NAMES.map((name) => (
                        <DropdownMenuItem
                          key={name}
                          aria-label={name}
                          title={name}
                          className={cn(
                            'size-9 justify-center rounded-full p-0',
                            form.icon === name && 'bg-primary-soft text-primary [&_svg]:text-primary',
                          )}
                          onSelect={() => setForm((current) => ({ ...current, icon: name }))}
                        >
                          <PromptShortcutIcon name={name} className="size-4" />
                          <span className="sr-only">{name}</span>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <TextInput
                    aria-label={t('promptShortcuts.colLabel')}
                    className="h-9 min-w-0 border-0 bg-transparent px-2 py-0 font-semibold shadow-none focus-visible:border-transparent focus-visible:ring-0"
                    value={form.label}
                    onChange={(event) => setForm((current) => ({ ...current, label: event.target.value }))}
                    required
                    autoFocus={creating}
                  />
                </div>
                <div className="flex h-[34px] shrink-0 items-center justify-end gap-1">
                  {!creating && selected ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      className="size-7 border-0 text-muted-foreground hover:bg-destructive-soft hover:text-destructive"
                      aria-label={t('common.delete')}
                      title={t('common.delete')}
                      onClick={() => setDeleting(selected)}
                    >
                      <Trash2 className="size-3.5" />
                    </Button>
                  ) : null}
                  <Button
                    type="submit"
                    size="sm"
                    variant="primary"
                    className="h-7 px-2.5 py-0 text-xs shadow-none [&_svg]:size-3.5"
                    loading={submitting}
                    disabled={!dirty || !form.label.trim() || !form.prompt}
                  >
                    <Save />
                    {t('common.save')}
                  </Button>
                </div>
              </div>

              {hasDefaultDiff ? (
                <div className="flex min-h-11 flex-wrap items-center gap-2 border-b border-warning/20 bg-warning-soft px-4 py-1.5">
                  <span className="flex min-w-0 flex-1 items-center gap-2 text-[0.8rem] font-semibold text-heading">
                    <CircleAlert className="size-3.5 shrink-0 text-warning" />
                    {t('promptShortcuts.differsFromDefault')}
                  </span>
                  <Button size="sm" onClick={() => setDiffOpen(true)}>
                    {t('promptShortcuts.showDiff')}
                  </Button>
                  <Button
                    size="sm"
                    onClick={() => setForm((current) => ({
                      ...current,
                      prompt: selected.default_prompt ?? current.prompt,
                    }))}
                  >
                    {t('promptShortcuts.useDefault')}
                  </Button>
                </div>
              ) : null}

              <div className="flex min-h-0 flex-1 flex-col p-4">
                {formError ? <Alert variant="error" className="mb-3">{formError.summary}</Alert> : null}
                <label
                  htmlFor="prompt-shortcut-prompt"
                  className="mb-1.5 text-[0.86rem] font-semibold text-heading"
                >
                  {t('promptShortcuts.colPrompt')}
                </label>
                <TextArea
                  id="prompt-shortcut-prompt"
                  className="min-h-80 flex-1 resize-none font-mono text-[1.125rem] leading-relaxed"
                  value={form.prompt}
                  onChange={(event) => setForm((current) => ({ ...current, prompt: event.target.value }))}
                  required
                />
              </div>

            </form>
          ) : (
            <div className="grid min-h-[420px] place-items-center p-6 text-center text-muted-foreground">
              {t('promptShortcuts.choosePrompt')}
            </div>
          )}
        </div>
      ) : null}

      <ConfirmDialog
        open={deleting !== null}
        title={t('promptShortcuts.deleteTitle')}
        confirmLabel={t('common.delete')}
        loading={deletingBusy}
        onConfirm={() => void confirmDelete()}
        onCancel={() => setDeleting(null)}
      >
        {deleting ? t('promptShortcuts.deleteConfirm', { name: deleting.label }) : null}
      </ConfirmDialog>

      <Modal
        open={diffOpen && hasDefaultDiff}
        wide
        title={t('promptShortcuts.diffTitle')}
        onClose={() => setDiffOpen(false)}
        footer={<Button onClick={() => setDiffOpen(false)}>{t('common.close')}</Button>}
      >
        {selected?.default_prompt != null ? (
          <PromptDiff before={selected.default_prompt} after={form.prompt} />
        ) : null}
      </Modal>
    </div>
  )
}

function NewPromptButton({
  onSelect,
}: {
  onSelect: (resourceType: FormState['resource_type']) => void
}) {
  const { t } = useI18n()
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="primary">
          <Plus className="size-4" />
          {t('promptShortcuts.new')}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>{t('promptShortcuts.selectReferenceType')}</DropdownMenuLabel>
        <DropdownMenuItem className="uppercase" onSelect={() => onSelect('')}>
          {t('promptShortcuts.noReference')}
        </DropdownMenuItem>
        {RESOURCE_TYPES.map((type) => (
          <DropdownMenuItem key={type} className="uppercase" onSelect={() => onSelect(type)}>
            <span className="font-mono text-[0.8rem]">{type}</span>
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function PromptDiff({ before, after }: { before: string; after: string }) {
  const lines = useMemo(() => diffLines(before, after), [after, before])
  return (
    <div className="overflow-hidden rounded-lg border border-border bg-background font-mono text-[0.78rem] leading-relaxed">
      {lines.map((line, index) => (
        <div
          key={`${index}-${line.type}`}
          className={cn(
            'grid grid-cols-[28px_minmax(0,1fr)] border-b border-border/45 last:border-b-0',
            line.type === 'add' && 'bg-success-soft text-success',
            line.type === 'del' && 'bg-destructive-soft text-destructive',
            line.type === 'same' && 'text-muted-foreground',
          )}
        >
          <span className="select-none border-r border-border/50 py-0.5 text-center opacity-70">
            {line.type === 'add' ? '+' : line.type === 'del' ? '−' : ' '}
          </span>
          <span className="whitespace-pre-wrap px-2.5 py-0.5">{line.text || ' '}</span>
        </div>
      ))}
    </div>
  )
}
