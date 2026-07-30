import zhCN from './locales/zh-CN'
import enUS from './locales/en-US'

/**
 * 语言注册表。
 *
 * 新增语言只需三步：
 * 1. 在 locales/ 下新增字典文件（类型 Record<MessageKey, string> 会强制补全所有 key）；
 * 2. 在 LOCALES 中追加一条记录（label 使用该语言自身的写法）；
 * 3. 在 DICTS 中挂上字典。
 */
export type MessageKey = keyof typeof zhCN

export const LOCALES = [
  { id: 'zh-CN', label: '简体中文' },
  { id: 'en-US', label: 'English' },
] as const

export type LocaleId = (typeof LOCALES)[number]['id']

export const DEFAULT_LOCALE: LocaleId = 'zh-CN'

const DICTS: Record<LocaleId, Record<MessageKey, string>> = {
  'zh-CN': zhCN,
  'en-US': enUS,
}

export type MessageParams = Record<string, string | number>

/** 供非 React 代码（如 API 错误层）读取当前语言；由 I18nProvider 同步 */
let activeLocale: LocaleId = DEFAULT_LOCALE

export function setActiveLocale(locale: LocaleId) {
  activeLocale = locale
}

export function getActiveLocale(): LocaleId {
  return activeLocale
}

/** 翻译并做 {param} 插值；缺 key 时回退默认语言，再回退 key 本身 */
export function translate(
  locale: LocaleId,
  key: MessageKey,
  params?: MessageParams,
): string {
  let text: string = DICTS[locale][key] ?? DICTS[DEFAULT_LOCALE][key] ?? key
  if (params) {
    for (const [name, value] of Object.entries(params)) {
      text = text.replaceAll(`{${name}}`, String(value))
    }
  }
  return text
}

export function isLocaleId(value: string): value is LocaleId {
  return LOCALES.some((l) => l.id === value)
}

/** 初始语言：本地存储 > 浏览器语言 > 默认 */
export function detectInitialLocale(storageKey: string): LocaleId {
  try {
    const saved = localStorage.getItem(storageKey)
    if (saved && isLocaleId(saved)) return saved
  } catch {
    /* ignore */
  }
  const nav = navigator.language
  const matched = LOCALES.find((l) => nav.toLowerCase().startsWith(l.id.split('-')[0]))
  return matched?.id ?? DEFAULT_LOCALE
}
