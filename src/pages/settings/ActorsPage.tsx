import { useEffect, useMemo, useState } from 'react'
import {
  Check,
  ChevronRight,
  Gauge,
  Loader2,
  Sparkles,
  X,
  type LucideIcon,
} from 'lucide-react'
import { listAiModels } from '@/api/aiModels'
import { listAIRoles, putAIRole } from '@/api/aiRoles'
import { ApiError } from '@/api/errors'
import { PageHeader } from '@/components/PageHeader'
import { OpenAICodexAuthCard } from '@/components/settings/OpenAICodexAuthCard'
import { Alert } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Field, Select, TextArea } from '@/components/ui/field'
import { useFlash } from '@/components/ui/flashContext'
import { Modal } from '@/components/ui/modal'
import { Spinner } from '@/components/ui/spinner'
import { useAsync } from '@/hooks/useAsync'
import type { MessageKey } from '@/i18n'
import { useI18n } from '@/i18n/context'
import type {
  AiModelInfo,
  AiProviderModels,
  ThinkingLevel,
} from '@/types/api'
import type { AIRole, AIRoleKey, AIRoles } from '@/types/aiRoles'

type AiFormState = {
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

const COMPACT_SELECT_CLASS_NAME =
  'h-7 w-full rounded-[6px] px-2 py-0 text-[0.82rem] focus-visible:ring-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary [&_svg]:size-3.5'

type RoleDef = {
  key: AIRoleKey
  icon: LucideIcon
  titleKey: MessageKey
  descKey: MessageKey
}

const ROLE_DEFS: RoleDef[] = [
  {
    key: 'topic_naming',
    icon: Sparkles,
    titleKey: 'actors.titleActor',
    descKey: 'actors.titleActorDesc',
  },
  {
    key: 'task_estimation',
    icon: Gauge,
    titleKey: 'actors.estimationActor',
    descKey: 'actors.estimationActorDesc',
  },
  {
    key: 'requirement_prioritization',
    icon: Gauge,
    titleKey: 'actors.priorityActor',
    descKey: 'actors.priorityActorDesc',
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

function defaultAiFields(catalog: AiProviderModels[]): AiFormState {
  const provider = catalog[0]?.provider ?? ''
  const modelInfo = catalog[0]?.models[0]
  const model = modelInfo?.model ?? ''
  const thinking_level = pickThinkingLevel(modelInfo?.thinking_levels ?? [])
  return { provider, model, thinking_level, system_prompt: '' }
}

export function ActorsPage() {
  const { t } = useI18n()
  const flash = useFlash()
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
  } = useAsync(async (signal) => (await listAIRoles(signal)).data, [])

  const [settings, setSettings] = useState<AIRoles | null>(null)
  const [open, setOpen] = useState(false)
  const [selectedRole, setSelectedRole] = useState<RoleDef | null>(null)
  const [editing, setEditing] = useState<AIRole | null>(null)
  const [form, setForm] = useState<AiFormState>(defaultAiFields([]))
  const [formError, setFormError] = useState<ApiError | null>(null)
  const [submitting, setSubmitting] = useState(false)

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

  useEffect(() => {
    if (settingsData) setSettings(settingsData)
  }, [settingsData])

  useEffect(() => {
    if (!open || editing || form.provider || catalog.length === 0) return
    setForm(defaultAiFields(catalog))
  }, [open, editing, form.provider, catalog])

  function openConfiguration(role: RoleDef) {
    const actor = settings?.[role.key] ?? null
    const provider = actor?.provider ?? ''
    const model = actor?.model ?? ''
    const modelInfo = findModel(catalog, provider, model)
    const thinking_level = pickThinkingLevel(
      modelInfo?.thinking_levels ?? (actor?.thinking_level ? [actor.thinking_level] : []),
      actor?.thinking_level,
    )

    setSelectedRole(role)
    setEditing(actor)
    setForm(
      actor
        ? {
            provider,
            model,
            thinking_level,
            system_prompt: actor.system_prompt ?? '',
          }
        : defaultAiFields(catalog),
    )
    setFormError(null)
    setOpen(true)
  }

  function onProviderChange(provider: string) {
    const models = findProvider(catalog, provider)?.models ?? []
    const modelInfo = models[0]
    setForm((previous) => ({
      ...previous,
      provider,
      model: modelInfo?.model ?? '',
      thinking_level: pickThinkingLevel(modelInfo?.thinking_levels ?? []),
    }))
  }

  function onModelChange(model: string) {
    const modelInfo = findModel(catalog, form.provider, model)
    setForm((previous) => ({
      ...previous,
      model,
      thinking_level: pickThinkingLevel(
        modelInfo?.thinking_levels ?? [],
        previous.thinking_level,
      ),
    }))
  }

  async function onSubmit(event: React.FormEvent) {
    event.preventDefault()
    if (!selectedRole) return

    setSubmitting(true)
    setFormError(null)

    try {
      const result = await putAIRole(selectedRole.key, {
        provider: form.provider.trim(),
        model: form.model.trim(),
        thinking_level: form.thinking_level,
        system_prompt: form.system_prompt.trim() || null,
      })
      setSettings(result.data)
      flash.success(t('actors.updated'))
      setOpen(false)
    } catch (error) {
      setFormError(
        error instanceof ApiError
          ? error
          : new ApiError({ status: 0, code: 'unknown', message: t('common.saveFailed') }),
      )
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <PageHeader title={t('actors.title')} description={t('actors.desc')} />

      <OpenAICodexAuthCard />

      <RoleAssignments
        settings={settings}
        settingsStatus={settingsStatus}
        settingsError={settingsError}
        reloadSettings={reloadSettings}
        onConfigure={openConfiguration}
      />

      <Modal
        open={open}
        title={
          selectedRole
            ? t('actors.configureTitle', { role: t(selectedRole.titleKey) })
            : t('actors.configure')
        }
        headerActions={
          <div className="flex h-7 items-center overflow-hidden rounded-full border border-border bg-card shadow-sm">
            <Button
              size="icon"
              variant="ghost"
              className="size-7 rounded-none border-0 border-r border-border p-0 text-muted-foreground shadow-none hover:bg-muted hover:text-card-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none [&_svg]:size-3.5"
              disabled={submitting}
              aria-label={t('common.save')}
              title={t('common.save')}
              onClick={() =>
                (document.getElementById('task-ai-form') as HTMLFormElement | null)?.requestSubmit()
              }
            >
              {submitting ? (
                <Loader2 className="animate-spin" aria-hidden />
              ) : (
                <Check aria-hidden />
              )}
            </Button>
            <Button
              size="icon"
              variant="ghost"
              className="size-7 rounded-none border-0 p-0 text-muted-foreground shadow-none hover:bg-muted hover:text-card-foreground focus-visible:z-10 focus-visible:ring-2 focus-visible:ring-ring/25 focus-visible:outline-none [&_svg]:size-3.5"
              disabled={submitting}
              aria-label={t('common.cancel')}
              title={t('common.cancel')}
              onClick={() => setOpen(false)}
            >
              <X aria-hidden />
            </Button>
          </div>
        }
        hideClose
        onClose={() => !submitting && setOpen(false)}
      >
        <form id="task-ai-form" className="flex flex-col gap-3" onSubmit={onSubmit}>
          {formError ? <Alert variant="error">{formError.summary}</Alert> : null}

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

          <div className="flex flex-col gap-2.5">
            <div className="min-w-0">
              <Field label={t('actors.provider')} error={formError?.fieldErrors.provider}>
                <Select
                  className={COMPACT_SELECT_CLASS_NAME}
                  value={form.provider}
                  onValueChange={onProviderChange}
                  options={providerOptions}
                  placeholder={t('actors.providerPlaceholder')}
                  disabled={providerOptions.length === 0}
                />
              </Field>
            </div>
            <div className="min-w-0">
              <Field label={t('actors.model')} error={formError?.fieldErrors.model}>
                <Select
                  className={COMPACT_SELECT_CLASS_NAME}
                  value={form.model}
                  onValueChange={onModelChange}
                  options={modelOptions}
                  placeholder={t('actors.modelPlaceholder')}
                  disabled={!form.provider || modelOptions.length === 0}
                />
              </Field>
            </div>
            <div className="min-w-0">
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
                  className={COMPACT_SELECT_CLASS_NAME}
                  value={form.thinking_level}
                  onValueChange={(thinking_level) =>
                    setForm((previous) => ({
                      ...previous,
                      thinking_level: thinking_level as ThinkingLevel,
                    }))
                  }
                  options={thinkingLevelOptions}
                  placeholder={t('actors.thinkingLevelPlaceholder')}
                  disabled={!form.model || thinkingLevelOptions.length === 0}
                />
              </Field>
            </div>
          </div>

          <Field
            label={t('actors.systemPrompt')}
            hint={t('actors.systemPromptHint')}
            error={formError?.fieldErrors.system_prompt}
          >
            <TextArea
              className="min-h-28 resize-y text-[0.88rem] leading-relaxed"
              value={form.system_prompt}
              onChange={(event) =>
                setForm((previous) => ({
                  ...previous,
                  system_prompt: event.target.value,
                }))
              }
              rows={4}
              placeholder={t('actors.systemPromptPlaceholder')}
            />
          </Field>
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
  onConfigure,
}: {
  settings: AIRoles | null
  settingsStatus: string
  settingsError: ApiError | null
  reloadSettings: () => void
  onConfigure: (role: RoleDef) => void
}) {
  const { t } = useI18n()

  return (
    <section className="overflow-hidden rounded-xl border border-border bg-card shadow-sm">
      <div className="flex min-h-12 items-center gap-2.5 border-b border-border/70 bg-background px-4 py-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/35 text-primary">
          <Sparkles className="size-3.5" aria-hidden />
        </span>
        <div className="min-w-0 sm:flex sm:items-baseline sm:gap-3">
          <h2 className="shrink-0 text-[0.95rem] font-semibold text-heading">
            {t('actors.taskAis')}
          </h2>
          <p className="mt-0.5 truncate text-[0.78rem] text-muted-foreground sm:mt-0">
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
        <div className="grid sm:grid-cols-2">
          {ROLE_DEFS.map((role) => {
            const Icon = role.icon
            const actor = settings[role.key]
            const modelLabel = [actor?.provider, actor?.model].filter(Boolean).join(' / ')
            return (
              <button
                key={role.key}
                type="button"
                className="group relative flex min-h-36 w-full cursor-pointer items-start gap-3 border-b border-border/70 bg-card px-4 py-4 text-left outline-none transition-colors last:border-b-0 hover:bg-muted/35 focus-visible:z-10 focus-visible:outline-2 focus-visible:outline-primary sm:border-b-0 sm:even:border-l"
                aria-label={t('actors.configureTitle', { role: t(role.titleKey) })}
                onClick={() => onConfigure(role)}
              >
                <span className="flex size-9 shrink-0 items-center justify-center rounded-xl border border-border bg-background text-muted-foreground shadow-sm transition-colors group-hover:border-primary/30 group-hover:text-primary">
                  <Icon className="size-4" aria-hidden />
                </span>
                <div className="flex min-w-0 flex-1 flex-col self-stretch">
                  <div className="flex min-w-0 items-center gap-2">
                    <h3 className="text-[0.95rem]">{t(role.titleKey)}</h3>
                  </div>
                  <p className="mt-1 text-[0.8rem] leading-snug text-muted-foreground">
                    {t(role.descKey)}
                  </p>
                  <div className="mt-auto flex min-w-0 flex-wrap items-center gap-1.5 pt-3">
                    <span className="max-w-full truncate rounded-md border border-border bg-background px-2 py-1 font-mono text-[0.72rem] text-heading">
                      {modelLabel || t('actors.notConfigured')}
                    </span>
                    {actor?.thinking_level ? (
                      <span className="rounded-md bg-muted px-2 py-1 text-[0.7rem] text-muted-foreground">
                        {actor.thinking_level}
                      </span>
                    ) : null}
                  </div>
                </div>
                <span className="mt-1 flex size-7 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors group-hover:bg-primary-soft group-hover:text-primary">
                  <ChevronRight className="size-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                </span>
              </button>
            )
          })}
        </div>
      ) : null}
    </section>
  )
}
