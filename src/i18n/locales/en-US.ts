import type { MessageKey } from '@/i18n'

/**
 * English (US)。类型 Record<MessageKey, string> 保证与 zh-CN 字典 key 全集一致，
 * 漏翻会在编译期报错。
 */
const dict: Record<MessageKey, string> = {
  // Common
  'common.cancel': 'Cancel',
  'common.confirm': 'Confirm',
  'common.save': 'Save',
  'common.create': 'Create',
  'common.retry': 'Retry',
  'common.edit': 'Edit',
  'common.delete': 'Delete',
  'common.close': 'Close',
  'common.loading': 'Loading…',
  'common.processing': 'Working…',
  'common.loadFailed': 'Failed to load',
  'common.backToList': 'Back to list',
  'common.noDescription': 'No description',
  'common.saveFailed': 'Failed to save',
  'common.deleteFailed': 'Failed to delete',
  'common.unknownError': 'Unknown error',

  // API errors (errors.ts)
  'error.code.validation_error': 'The submitted content failed validation',
  'error.code.not_found': 'Resource not found; it may have been archived or deleted',
  'error.code.stale_document':
    'The document was updated by someone else; retry based on the latest version',
  'error.code.task_state_conflict': 'The task state has changed; refresh and try again',
  'error.code.dependency_cycle': 'Task dependencies form a cycle; check the dependency graph',
  'error.code.task_blocked': 'The task is blocked by upstream work and cannot be claimed yet',
  'error.code.review_round_open': 'A review round is already in progress',
  'error.code.invalid_block_op': 'Invalid document operation',
  'error.code.invalid_estimate': 'Invalid three-point estimate (must satisfy O ≤ M ≤ P)',
  'error.code.task_not_splittable': 'The task cannot be split in its current state',
  'error.code.unauthorized': 'Unauthorized; check the deployment token configuration',
  'error.code.forbidden': 'You do not have permission to perform this action',
  'error.http.401': 'Unauthorized; check the deployment token configuration',
  'error.http.403': 'You do not have permission to perform this action',
  'error.http.404': 'Resource not found',
  'error.http.409': 'Conflict; refresh and try again',
  'error.http.422': 'The submitted content failed validation',
  'error.http.500': 'Server error; please try again later',
  'error.http.fallback': 'Request failed (HTTP {status})',
  'error.network.aborted': 'Request cancelled',
  'error.network.unreachable': 'Cannot reach the server; make sure the backend is running',
  'error.network.invalidJson': 'The server returned a non-JSON response',
  'error.fieldSummary': '{field}: {message}',
  'error.field.name': 'Name',
  'error.field.slug': 'Slug',
  'error.field.description': 'Description',
  'error.field.kind': 'Type',
  'error.field.provider': 'Provider',
  'error.field.model': 'Model',
  'error.field.thinking_level': 'Thinking level',
  'error.field.system_prompt': 'System prompt',
  'error.field.enabled': 'Enabled',
  'error.field.git_url': 'Git URL',
  'error.field.branch': 'Branch',
  'error.field.credential_id': 'Credential',
  'error.field.username': 'Username',
  'error.field.token': 'Token',
  'error.field.base': 'Overall',

  // Navigation
  'nav.main': 'Main navigation',
  'nav.projects': 'Projects',
  'nav.actors': 'Actors',
  'nav.credentials': 'Repo credentials',
  'nav.settings': 'Settings',

  // Status
  'status.active': 'Active',
  'status.archived': 'Archived',

  // Alert
  'alert.error': 'Error',
  'alert.info': 'Info',
  'alert.success': 'Success',
  'alert.warning': 'Warning',

  // Theme switcher
  'theme.menuLabel': 'Theme',
  'theme.system': 'System',
  'theme.group.light': 'Light',
  'theme.group.dark': 'Dark',
  'theme.tooltip': 'Theme: {label}',
  'theme.switchTo': 'Switch theme, current: {label}',
  'theme.name.light': 'Parchment',
  'theme.name.solarized': 'Solarized',
  'theme.name.dark': 'Ink Night',
  'theme.name.dracula': 'Dracula',

  // Language switcher
  'language.menuLabel': 'Language',
  'language.switchTo': 'Switch language, current: {label}',

  // Project list
  'projects.title': 'Projects',
  'projects.desc':
    'Document-centric project management. Create a project first, then discuss documents and break down tasks within it.',
  'projects.new': 'New project',
  'projects.emptyTitle': 'No projects yet',
  'projects.emptyDesc':
    'Create a project to start writing docs with AI, iterating on annotations, and breaking down tasks.',
  'projects.createFailed': 'Failed to create project',
  'projects.form.name': 'Name',
  'projects.form.namePlaceholder': 'e.g. PMO System',
  'projects.form.slug': 'Slug',
  'projects.form.slugHint': 'Used in URLs and the CLI; letters, digits, and hyphens',
  'projects.form.slugChangeHint': 'Changing this changes the URL',
  'projects.form.description': 'Description',
  'projects.form.descriptionHint': 'Injected as part of the AI context',
  'projects.form.descriptionPlaceholder': 'What problem does this project solve?',

  // Project detail
  'project.updated': 'Project updated',
  'project.updateFailed': 'Failed to update project',
  'project.edit': 'Edit project',
  'project.archive': 'Archive',
  'project.archived': 'Project archived',
  'project.archiveFailed': 'Failed to archive project',
  'project.archiveConfirm': 'Archive project "{name}"? This cannot be undone.',
  'project.archiveConfirmTitle': 'Archive project',
  'project.loadFailed': 'Unable to load project',
  'project.overview': 'Overview',
  'project.createdAt': 'Created',
  'project.updatedAt': 'Updated',
  'project.repos': 'Repositories',
  'project.reposHint':
    'Mounted read-only so AI can read the real code. Until sync is wired up, this page only manages configuration.',
  'project.addRepo': 'Add repository',
  'project.editRepo': 'Edit repository',
  'project.reposEmptyTitle': 'No repositories configured',
  'project.reposEmptyDesc':
    'Optional. Public repos need no credential; for private repos, create a token under "Repo credentials" first.',
  'project.repoAdded': 'Repository added',
  'project.repoUpdated': 'Repository updated',
  'project.repoDeleted': 'Repository deleted',
  'project.repoSaveFailed': 'Failed to save repository',
  'project.repoDeleteConfirm': 'Delete repository "{name}"?',
  'project.repoDeleteConfirmTitle': 'Delete repository',
  'project.repoColName': 'Directory',
  'project.repoColUrl': 'Git URL',
  'project.repoColBranch': 'Branch',
  'project.repoColCredential': 'Credential',
  'project.repoColSync': 'Last synced',
  'project.syncFailed': 'Failed',
  'project.repoNameHint': 'Directory name when mounted into the agent workspace',
  'project.repoUrlHint': 'HTTPS is required when a credential is configured',
  'project.repoCredentialHint': 'Leave empty for public repositories',
  'project.noCredential': '(No credential)',
  'project.futureTitle': 'Coming next',
  'project.futureDesc':
    'The document tree, AI sessions, annotation review, and task board APIs are not ready yet. This page gets projects and repository configuration working first.',

  // Actors
  'actors.title': 'Actors',
  'actors.desc':
    'Humans and AI side by side. An AI persona binds a model, thinking level, and system prompt — it is not an identity system and has no login fields.',
  'actors.addHuman': 'Add human',
  'actors.addAi': 'Add AI persona',
  'actors.emptyTitle': 'No actors yet',
  'actors.emptyDesc':
    'Create at least one "me" and one or two AI personas (e.g. an architect, a copywriter).',
  'actors.humans': 'Humans',
  'actors.aiPersonas': 'AI personas',
  'actors.note':
    'LLM credentials are not configured here — they are managed by pi on the server. No API key inputs appear in settings.',
  'actors.created': 'Actor created',
  'actors.updated': 'Actor updated',
  'actors.toggleFailed': 'Failed to toggle actor status',
  'actors.editTitle': 'Edit actor',
  'actors.kind': 'Type',
  'actors.kindHuman': 'Human',
  'actors.kindAi': 'AI',
  'actors.kindImmutable': 'Type: {kind} (cannot be changed after creation)',
  'actors.name': 'Name',
  'actors.namePlaceholderAi': 'Architect',
  'actors.namePlaceholderHuman': 'Me',
  'actors.description': 'Description',
  'actors.descriptionPlaceholder': 'What it is good at, shown to humans',
  'actors.enabled': 'Enabled',
  'actors.disabled': 'Disabled',
  'actors.disable': 'Disable',
  'actors.enable': 'Enable',
  'actors.provider': 'Provider',
  'actors.model': 'Model',
  'actors.thinkingLevel': 'Thinking level',
  'actors.systemPrompt': 'System prompt',
  'actors.systemPromptHint': 'Standing instructions prepended before the pre-injection',
  'actors.systemPromptPlaceholder':
    'You are a technical writer who values architectural clarity…',

  // Repo credentials
  'credentials.title': 'Repo credentials',
  'credentials.desc':
    'HTTPS tokens for private repositories. Tokens are write-only — the list never shows the secret.',
  'credentials.new': 'New credential',
  'credentials.editTitle': 'Edit credential',
  'credentials.emptyTitle': 'No repo credentials yet',
  'credentials.emptyDesc':
    'Public repositories need no credential. For private repos, a fine-grained, read-only PAT is recommended.',
  'credentials.created': 'Credential created',
  'credentials.updated': 'Credential updated',
  'credentials.deleted': 'Credential deleted',
  'credentials.deleteConfirm':
    'Delete credential "{name}"? Repositories referencing it will no longer use a credential.',
  'credentials.deleteConfirmTitle': 'Delete credential',
  'credentials.colName': 'Name',
  'credentials.colUsername': 'Username',
  'credentials.colCreated': 'Created',
  'credentials.colUpdated': 'Updated',
  'credentials.usernameHint':
    'Username placeholder for HTTPS auth; on GitHub the token itself is commonly used as the password and the username can be anything',
  'credentials.tokenHintEdit': 'Leave blank to keep the current token',
  'credentials.tokenHintNew': 'It cannot be read back after creation',
  'credentials.note':
    'This is not an LLM API key. AI model credentials are managed by pi on the server; PMO neither reads nor writes them.',
}

export default dict
