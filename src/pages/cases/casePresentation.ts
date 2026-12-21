import { useLocation } from 'react-router-dom'
import { ApiError } from '@/api/errors'
import { useI18n } from '@/i18n/context'

export function useCaseCopy() {
  const { locale } = useI18n()
  return (en: string, zh: string) => locale === 'zh-CN' ? zh : en
}

export const inputClass = 'min-w-0 rounded-md border border-input bg-background px-3 py-2'
export const layoutClass = 'mx-auto w-full max-w-4xl space-y-4 overflow-auto p-4 [overflow-wrap:anywhere] sm:p-8'

export function caseErrorText(error: unknown, copy: ReturnType<typeof useCaseCopy>, write = false) {
  const status = error instanceof ApiError ? error.status : 0
  if (status === 401 || status === 403) return copy('Access is unavailable. Sign in or check permissions.', '访问不可用。请登录或核对权限。')
  if (status === 404) return copy('This record is not available.', '该记录当前不可用。')
  if (status === 422 || status === 400) return copy('The input was rejected. Check the entered values.', '输入未通过校验，请核对后修改。')
  if (status === 409) return copy('The record or request changed. Reload and compare before continuing.', '记录或请求已变化，请重读并核对再继续。')
  return write ? copy('Result unknown. Verify the record before making a new change.', '结果未知。发起新操作前请核实记录。') :
    copy('Could not read the complete result. Reload to try again.', '未能读取完整结果。请重新加载。')
}

export function lostAccess(error: unknown) {
  return error instanceof ApiError && [401, 403, 404].includes(error.status)
}

export function useCaseReturn() {
  const { pathname, search } = useLocation()
  return { caseReturn: pathname + search }
}

export function safeCaseReturn(state: unknown, fallback: string) {
  if (!state || typeof state !== 'object' || !('caseReturn' in state) || typeof state.caseReturn !== 'string') return fallback
  const value = state.caseReturn
  const path = /^(?:\/cases(?:\/[\da-f-]{36})?|\/facts|\/habits(?:\/[\da-f-]{36})?)\/?(?:\?[^#]*)?$/i
  return path.test(value) && ![...value].some(c => c === '\\' || c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127) ? value : fallback
}
