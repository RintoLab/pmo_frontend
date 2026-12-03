import { createContext, useContext } from 'react'

export type FlashVariant = 'error' | 'info' | 'success' | 'warning'

export type FlashInput = {
  message: string
  title?: string
  variant?: FlashVariant
  /** 自动关闭毫秒数；默认保留至清除或下一条提示。 */
  duration?: number
}

export type FlashApi = {
  show: (input: FlashInput) => string
  success: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  error: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  info: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  warning: (message: string, opts?: Omit<FlashInput, 'message' | 'variant'>) => string
  dismiss: (id: string) => void
  clear: () => void
}

export const FlashContext = createContext<FlashApi | null>(null)

export function useFlash(): FlashApi {
  const context = useContext(FlashContext)
  if (!context) {
    throw new Error('useFlash must be used within FlashProvider')
  }
  return context
}
