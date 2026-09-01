import { useEffect, useMemo, useState } from 'react'
import {
  BookOpenText,
  Gauge,
  ListTree,
  MessageSquareReply,
  Plus,
  Sparkles,
  type LucideIcon,
} from 'lucide-react'
import { listAiModels } from '@/api/aiModels'
import { createActor, listActors, updateActor } from '@/api/actors'
import { getSettings, updateSettingActor } from '@/api/settings'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select, TextArea, TextInput } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { OpenAICodexAuthCard } from '@/components/settings/OpenAICodexAuthCard'
import { useAsync } from '@/hooks/useAsync'
import { selectableAiActors } from '@/lib/conversations'
import type { MessageKey } from '@/i18n'
import { useI18n } from '@/i18n/context'
import type {
  Actor,
  ActorCreateInput,
  AiModelInfo,
  AiProviderModels,
  ThinkingLevel,
} from '@/types/api'
import type { SettingActorKey, SystemSettings } from '@/types/settings'

type AiFormState = {
  name: string
  description: string
  provider: string
  model: string
  thinking_level: ThinkingLevel
  system_prompt: string
}

const EMPTY_CATALOG: AiProviderModels[] = []
const EMPTY_MODELS: AiModelInfo[] = []
const EMPTY_THINKING_LEVELS: ThinkingLevel[] = []

const PREFERRED_THINKING_LEVELS: ThinkingLevel[] = [
  'medium',
  'high',
  'low',
  'off',
  'max',
  'minimal',
  'xhigh',
]

type RoleDef = {
  key: SettingActorKey
  icon: LucideIcon
  titleKey: MessageKey
  descKey: MessageKey
  selectKey: MessageKey
  fallbackKey: MessageKey
  fallbackHintKey: MessageKey
  updatedKey: MessageKey
}

const ROLE_DEFS: RoleDef[] = [
  {
    key: 'title_actor',
    icon: Sparkles,
    titleKey: 'actors.titleActor',
    descKey: 'actors.titleActorDesc',
    selectKey: 'actors.titleActorSelect',
    fallbackKey: 'actors.titleActorFallback',
    fallbackHintKey: 'actors.titleActorFallbackHint',
    updatedKey: 'actors.titleActorUpdated',
  },
  {
    key: 'decomposition_actor',
    icon: ListTree,
    titleKey: 'actors.decompositionActor',
    descKey: 'actors.decompositionActorDesc',
    selectKey: 'actors.decompositionActorSelect',
    fallbackKey: 'actors.decompositionActorFallback',
    fallbackHintKey: 'actors.decompositionActorFallbackHint',
    updatedKey: 'actors.decompositionActorUpdated',
  },
  {
    key: 'estimation_actor',
    icon: Gauge,
    titleKey: 'actors.estimationActor',
    descKey: 'actors.estimationActorDesc',
    selectKey: 'actors.estimationActorSelect',
    fallbackKey: 'actors.estimationActorFallback',
    fallbackHintKey: 'actors.estimationActorFallbackHint',
    updatedKey: 'actors.estimationActorUpdated',
  },
  {
    key: 'annotation_actor',
    icon: MessageSquareReply,
    titleKey: 'actors.annotationActor',
    descKey: 'actors.annotationActorDesc',
    selectKey: 'actors.annotationActorSelect',
    fallbackKey: 'actors.annotationActorFallback',
    fallbackHintKey: 'actors.annotationActorFallbackHint',
    updatedKey: 'actors.annotationActorUpdated',
  },
  {
    key: 'review_actor',
    icon: BookOpenText,
    titleKey: 'actors.reviewActor',
    descKey: 'actors.reviewActorDesc',
    selectKey: 'actors.reviewActorSelect',
    fallbackKey: 'actors.reviewActorFallback',
    fallbackHintKey: 'actors.reviewActorFallbackHint',
    updatedKey: 'actors.reviewActorUpdated',
  },
]

function pickThinkingLevel(
  levels: readonly ThinkingLevel[],
  preferred?: ThinkingLevel | null,
): ThinkingLevel {
  if (preferred && levels.includes(preferred)) return preferred
  for (const level of PREFERRED_THINKING_LEVELS) {
    if (levels.includes(level)) return level
  }
  return levels[0] ?? 'off'
}

function findProvider(
  catalog: AiProviderModels[],
  provider: string,
): AiProviderModels | undefined {
  return catalog.find((item) => item.provider === provider)
}

function findModel(
  catalog: AiProviderModels[],
  provider: string,
  model: string,
): AiModelInfo | undefined {
  return findProvider(catalog, provider)?.models.find((item) => item.model === model)
}

function defaultAiFields(catalog: AiProviderModels[]): Pick<
  AiFormState,
  'provider' | 'model' | 'thinking_level'
> {
  const provider = catalog[0]?.provider ?? ''
  const modelInfo = catalog[0]?.models[0]
  const model = modelInfo?.model ?? ''
  const thinking_level = pickThinkingLevel(modelInfo?.thinking_levels ?? [])
  return { provider, model, thinking_level }
}

const emptyAiForm = (catalog: AiProviderModels[] = []): AiFormState => ({
  name: '',
  description: '',
  ...defaultAiFields(catalog),
  system_prompt: '',
})

export function ActorsPage() {
  const { t } = useI18n()
  const flash = useFlash()
  const { status, data, error, reload } = useAsync(
    async (signal) => (await listActors(signal)).data,
    [],
  )
  const {
    status: modelsStatus,
    data: modelsCatalog,
    error: modelsError,
    reload: reloadModels,
  } = useAsync(async (signal) => (await listAiModels(signal)).data, [])
  const {
    status: settingsStatus,
    data: settingsData,
    error: settingsError,
    reload: reloadSettings,
  } = useAsync(async (signal) => (await getSettings(signal)).data, [])

  const [settings, setSettings] = useState<SystemSettings | null>(null)
  const [busyKeys, setBusyKeys] = useState<
    Partial<Record<SettingActorKey, boolean>>
  >({})
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState<Actor | null>(null)
  const [form, setForm] = useState<AiFormState>(emptyAiForm())
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

  const ais = (data ?? []).filter((a) => a.kind === 'ai')
  const personas = ais.filter((actor) => !actor.default)

  function actorOptions(
    selected: Actor | null,
    emptyLabel: string,
  ): Array<{ value: string; label: string }> {
    const candidates = selectableAiActors(ais).filter((actor) => actor.enabled)
    if (
      selected &&
      !selected.default &&
      !candidates.some((actor) => actor.id === selected.id)
    ) {
      candidates.unshift(selected)
    }
    return [
      { value: '', label: emptyLabel },
      ...candidates.map((actor) => ({
        value: actor.id,
        label:
          actor.provider || actor.model
            ? `${actor.name} · ${[actor.provider, actor.model].filter(Boolean).join(' / ')}`
            : actor.name,
      })),
    ]
  }

  function optionsFor(role: RoleDef) {
    return actorOptions(settings?.[role.key] ?? null, t(role.fallbackKey))
  }

  const catalog = modelsCatalog ?? EMPTY_CATALOG

  const providerModels = useMemo(
    () => findProvider(catalog, form.provider)?.models ?? EMPTY_MODELS,
    [catalog, form.provider],
  )
  const selectedModel = useMemo(
    () => findModel(catalog, form.provider, form.model),
    [catalog, form.provider, form.model],
  )
  const thinkingLevels = useMemo(
    () => selectedModel?.thinking_levels ?? EMPTY_THINKING_LEVELS,
    [selectedModel],
  )

  const providerOptions = useMemo(() => {
    const options = catalog.map((item) => ({
      value: item.provider,
      label: item.provider,
    }))
    if (form.provider && !options.some((opt) => opt.value === form.provider)) {
      options.unshift({ value: form.provider, label: form.provider })
    }
    return options
  }, [catalog, form.provider])

  const modelOptions = useMemo(() => {
    const options = providerModels.map((item) => ({
      value: item.model,
      label: item.name ? `${item.name} (${item.model})` : item.model,
    }))
    if (form.model && !options.some((opt) => opt.value === form.model)) {
      options.unshift({ value: form.model, label: form.model })
    }
    return options
  }, [providerModels, form.model])

  const thinkingLevelOptions = useMemo(() => {
    const options = thinkingLevels.map((level) => ({
      value: level,
      label: level,
    }))
    if (
      form.thinking_level &&
      !options.some((opt) => opt.value === form.thinking_level)
    ) {
      options.unshift({
        value: form.thinking_level,
        label: form.thinking_level,
      })
    }
    return options
  }, [thinkingLevels, form.thinking_level])

  function openCreate() {
    setEditing(null)
    setForm(emptyAiForm(catalog))
    setFormError(null)
    setOpen(true)
  }

  function openEdit(actor: Actor) {
    const provider = actor.provider ?? ''
    const model = actor.model ?? ''
    const modelInfo = findModel(catalog, provider, model)
    const thinking_level = pickThinkingLevel(
      modelInfo?.thinking_levels ?? (actor.thinking_level ? [actor.thinking_level] : []),
      actor.thinking_level,
    )

    setEditing(actor)
    setForm({
      name: actor.name,
      description: actor.description ?? '',
      provider,
      model,
      thinking_level,
      system_prompt: actor.system_prompt ?? '',
    })
    setFormError(null)
    setOpen(true)
  }

  function onProviderChange(provider: string) {
    const models = findProvider(catalog, provider)?.models ?? []
    const modelInfo = models[0]
    setForm((p) => ({
      ...p,
      provider,
      model: modelInfo?.model ?? '',
      thinking_level: pickThinkingLevel(modelInfo?.thinking_levels ?? []),
    }))
  }

  function onModelChange(model: string) {
    const modelInfo = findModel(catalog, form.provider, model)
    setForm((p) => ({
      ...p,
      model,
      thinking_level: pickThinkingLevel(
        modelInfo?.thinking_levels ?? [],
        p.thinking_level,
      ),
    }))
  }

  useEffect(() => {
    if (settingsData) setSettings(settingsData)
  }, [settingsData])

  // 弹窗打开后模型目录才就绪时，给新建 AI 表单补默认值
  useEffect(() => {
    if (!open || editing) return
    if (form.provider || catalog.length === 0) return
    setForm((p) => ({ ...p, ...defaultAiFields(catalog) }))
  }, [open, editing, form.provider, catalog])

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault()
    setSubmitting(true)
    setFormError(null)

    try {
      if (editing) {
        await updateActor(
          editing.id,
          editing.default
            ? {
                name: form.name.trim(),
                description: form.description.trim() || null,
              }
            : {
                kind: 'ai',
                name: form.name.trim(),
                description: form.description.trim() || null,
                provider: form.provider.trim(),
                model: form.model.trim(),
                thinking_level: form.thinking_level,
                system_prompt: form.system_prompt.trim() || null,
              },
        )
        flash.success(t('actors.updated'))
      } else {
        const payload: ActorCreateInput = {
          kind: 'ai',
          name: form.name.trim(),
          description: form.description.trim() || null,
          provider: form.provider.trim(),
          model: form.model.trim(),
          thinking_level: form.thinking_level,
          system_prompt: form.system_prompt.trim() || null,
        }
        await createActor(payload)
        flash.success(t('actors.created'))
      }
      setOpen(false)
      await Promise.all([reload(), reloadSettings()])
    } catch (err) {
      setFormError(
        err instanceof ApiError
          ? err
          : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  async function changeRoleActor(role: RoleDef, actorId: string) {
    const nextId = actorId || null
    const currentId = settings?.[role.key]?.id ?? null
    if (!settings || busyKeys[role.key] || nextId === currentId) return
    setBusyKeys((prev) => ({ ...prev, [role.key]: true }))
    try {
      // PUT 返回完整 settings，直接替换，避免本地拼接产生过期角色。
      const result = await updateSettingActor(role.key, nextId)
      setSettings(result.data)
      flash.success(t(role.updatedKey))
    } catch (err) {
      flash.error(err instanceof ApiError ? err.summary : t('common.saveFailed'))
    } finally {
      setBusyKeys((prev) => ({ ...prev, [role.key]: false }))
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <PageHeader
        title={t('actors.title')}
        description={t('actors.desc')}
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

      {status === 'loading' && !data ? <Spinner /> : null}

      <RoleAssignments
        settings={settings}
        settingsStatus={settingsStatus}
        settingsError={settingsError}
        reloadSettings={reloadSettings}
        busyKeys={busyKeys}
        optionsFor={optionsFor}
        onChange={changeRoleActor}
      />

      {data ? (
        <section className="rounded-lg border border-border bg-card p-3 shadow-card">
          <h2 className="mb-2.5">{t('actors.aiPersonas')}</h2>
          <div className="grid grid-cols-[repeat(auto-fill,minmax(200px,1fr))] gap-2">
            {personas.map((actor) => (
              <ActorCard
                key={actor.id}
                actor={actor}
                onEdit={() => openEdit(actor)}
              />
            ))}
            <button
              type="button"
              className="group flex min-h-20 w-full cursor-pointer items-center justify-center rounded-md border border-dashed border-primary/35 bg-primary-soft/25 p-2.5 outline-none transition-colors hover:border-primary/60 hover:bg-primary-soft/50 focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/20"
              aria-label={t('actors.addAi')}
              onClick={openCreate}
            >
              <span className="flex size-9 items-center justify-center rounded-full bg-primary-soft text-primary transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                <Plus className="size-4" aria-hidden />
              </span>
            </button>
          </div>
        </section>
      ) : null}

      <section className="rounded-lg border border-border bg-muted px-5 py-4">
        <p className="text-[0.9rem] text-muted-foreground">{t('actors.note')}</p>
      </section>

      <OpenAICodexAuthCard />

      <Modal
        open={open}
        title={
          editing?.default
            ? t('actors.defaultEditTitle')
            : editing
              ? t('actors.editAiTitle')
              : t('actors.addAi')
        }
        onClose={() => !submitting && setOpen(false)}
        wide
        footer={
          <>
            <Button onClick={() => setOpen(false)} disabled={submitting}>
              {t('common.cancel')}
            </Button>
            <Button
              variant="primary"
              loading={submitting}
              onClick={() =>
                (document.getElementById('actor-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {t('common.save')}
            </Button>
          </>
        }
      >
        <form id="actor-form" className="flex flex-col gap-3.5" onSubmit={onSubmit}>
          {formError ? <Alert variant="error">{formError.summary}</Alert> : null}

          <Field label={t('actors.name')} error={formError?.fieldErrors.name}>
            <TextInput
              value={form.name}
              onChange={(e) => setForm((p) => ({ ...p, name: e.target.value }))}
              placeholder={t('actors.namePlaceholderAi')}
              required
              autoFocus
            />
          </Field>

          <Field label={t('actors.description')} error={formError?.fieldErrors.description}>
            <TextArea
              value={form.description}
              onChange={(e) =>
                setForm((p) => ({ ...p, description: e.target.value }))
              }
              rows={2}
              placeholder={t('actors.descriptionPlaceholder')}
            />
          </Field>

          {editing?.default ? (
            <Alert>{t('actors.defaultDesc')}</Alert>
          ) : (
            <>
              {modelsError ? (
                <Alert variant="error" title={t('actors.modelsLoadFailed')}>
                  {modelsError.summary}
                  <div className="mt-2">
                    <Button size="sm" onClick={() => void reloadModels()}>
                      {t('common.retry')}
                    </Button>
                  </div>
                </Alert>
              ) : null}

              {modelsStatus === 'loading' && !modelsCatalog ? <Spinner /> : null}

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <Field label={t('actors.provider')} error={formError?.fieldErrors.provider}>
                  <Select
                    value={form.provider}
                    onValueChange={onProviderChange}
                    options={providerOptions}
                    placeholder={t('actors.providerPlaceholder')}
                    disabled={providerOptions.length === 0}
                  />
                </Field>
                <Field label={t('actors.model')} error={formError?.fieldErrors.model}>
                  <Select
                    value={form.model}
                    onValueChange={onModelChange}
                    options={modelOptions}
                    placeholder={t('actors.modelPlaceholder')}
                    disabled={!form.provider || modelOptions.length === 0}
                  />
                </Field>
              </div>
              <Field
                label={t('actors.thinkingLevel')}
                hint={
                  form.model && thinkingLevels.length === 0
                    ? t('actors.noThinkingLevels')
                    : undefined
                }
                error={formError?.fieldErrors.thinking_level}
              >
                <Select
                  value={form.thinking_level}
                  onValueChange={(thinking_level) =>
                    setForm((p) => ({
                      ...p,
                      thinking_level: thinking_level as ThinkingLevel,
                    }))
                  }
                  options={thinkingLevelOptions}
                  placeholder={t('actors.thinkingLevelPlaceholder')}
                  disabled={!form.model || thinkingLevelOptions.length === 0}
                />
              </Field>
              <Field
                label={t('actors.systemPrompt')}
                hint={t('actors.systemPromptHint')}
                error={formError?.fieldErrors.system_prompt}
              >
                <TextArea
                  value={form.system_prompt}
                  onChange={(e) =>
                    setForm((p) => ({ ...p, system_prompt: e.target.value }))
                  }
                  rows={5}
                  placeholder={t('actors.systemPromptPlaceholder')}
                />
              </Field>
            </>
          )}
        </form>
      </Modal>
    </div>
  )
}

function RoleAssignments({
  settings,
  settingsStatus,
  settingsError,
  reloadSettings,
  busyKeys,
  optionsFor,
  onChange,
}: {
  settings: SystemSettings | null
  settingsStatus: string
  settingsError: ApiError | null
  reloadSettings: () => void
  busyKeys: Partial<Record<SettingActorKey, boolean>>
  optionsFor: (role: RoleDef) => Array<{ value: string; label: string }>
  onChange: (role: RoleDef, actorId: string) => void
}) {
  const { t } = useI18n()

  return (
    <section className="overflow-hidden rounded-lg border border-primary/20 bg-card shadow-card">
      <div className="flex items-start gap-3 border-b border-border bg-primary-soft/55 px-5 py-4">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-md bg-primary text-primary-foreground shadow-sm">
          <Sparkles className="size-4" aria-hidden />
        </span>
        <div>
          <h2>{t('actors.taskAis')}</h2>
          <p className="mt-0.5 max-w-[68ch] text-[0.84rem] leading-snug text-muted-foreground">
            {t('actors.taskAisDesc')}
          </p>
        </div>
      </div>

      {settingsError ? (
        <div className="p-4">
          <Alert variant="error" title={t('actors.taskAisLoadFailed')}>
            {settingsError.summary}
            <div className="mt-2">
              <Button size="sm" onClick={() => void reloadSettings()}>
                {t('common.retry')}
              </Button>
            </div>
          </Alert>
        </div>
      ) : settingsStatus === 'loading' && !settings ? (
        <div className="p-4">
          <Spinner />
        </div>
      ) : settings ? (
        <div className="grid gap-2 p-3 sm:grid-cols-2 lg:grid-cols-3">
          {ROLE_DEFS.map((role) => {
            const Icon = role.icon
            const actor = settings[role.key]
            return (
              <div
                key={role.key}
                className="flex min-h-36 flex-col rounded-md border border-border bg-background p-3.5 transition-colors hover:border-primary/30"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <span className="flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
                    <Icon className="size-4" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[0.95rem]">{t(role.titleKey)}</h3>
                    <p className="mt-1 line-clamp-2 text-[0.8rem] leading-snug text-muted-foreground">
                      {t(role.descKey)}
                    </p>
                    {!actor ? (
                      <p className="mt-1 text-[0.75rem] text-warning">
                        {t(role.fallbackHintKey)}
                      </p>
                    ) : null}
                  </div>
                </div>
                <div className="mt-auto min-w-0 pt-3">
                  <Select
                    value={actor?.id ?? ''}
                    onValueChange={(value) => onChange(role, value)}
                    options={optionsFor(role)}
                    disabled={Boolean(busyKeys[role.key])}
                    aria-label={t(role.selectKey)}
                  />
                </div>
              </div>
            )
          })}
        </div>
      ) : null}
    </section>
  )
}

function ActorCard({
  actor,
  onEdit,
}: {
  actor: Actor
  onEdit: () => void
}) {
  const { t } = useI18n()
  return (
    <article
      className="cursor-pointer rounded-md border border-border bg-background p-2.5 outline-none transition-colors hover:border-primary/40 hover:bg-muted/35 focus-visible:border-primary focus-visible:ring-3 focus-visible:ring-ring/20"
      role="button"
      tabIndex={0}
      aria-label={`${t('common.edit')} ${actor.name}`}
      onClick={onEdit}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault()
          onEdit()
        }
      }}
    >
      <div className="flex items-start gap-1.5">
        <div className="flex min-w-0 flex-wrap items-center gap-1">
          <h3 className="truncate text-[0.92rem]">{actor.name}</h3>
        </div>
      </div>
      {actor.description ? (
        <p className="mt-0.5 line-clamp-1 text-[0.78rem] leading-snug text-muted-foreground">
          {actor.description}
        </p>
      ) : null}
      <div className="mt-1.5 flex min-w-0 items-center gap-1.5 overflow-hidden text-[0.72rem] text-muted-foreground">
        <span
          className="min-w-0 flex-1 truncate font-mono text-heading"
          title={[actor.provider, actor.model].filter(Boolean).join(' / ')}
        >
          {[actor.provider, actor.model].filter(Boolean).join(' / ') || '—'}
        </span>
        <span aria-hidden>·</span>
        <span className="shrink-0">{actor.thinking_level ?? '—'}</span>
      </div>
    </article>
  )
}
