import { useCallback } from 'react'
import { useLocation, useNavigate, useSearchParams } from 'react-router-dom'

/** history.state 标记：当前条目是由该 search param 叠加层 push/replace 出来的 */
const OVERLAY_STATE_KEY = '__overlayParam'

type HistoryState = {
  [OVERLAY_STATE_KEY]?: string
  [key: string]: unknown
}

function asHistoryState(state: unknown): HistoryState | null {
  if (typeof state !== 'object' || state == null) return null
  return state as HistoryState
}

/**
 * 把叠加层（详情弹层等）的打开实体 id 同步到 URL search param，
 * 使鼠标/键盘前进后退能开合，而不必点关闭按钮。
 *
 * - 打开：push 历史；若同 param 已打开（如卡片间跳转）则 replace，避免堆栈过深
 * - 关闭按钮：当前条目由本叠加层写入时 history.back（前进可再打开）；
 *   深链直达无 state 时 replace 清掉 param，避免误退到站外
 * - 浏览器后退/前进：随 URL 自动开合
 */
export function useSearchParamOverlay(param: string) {
  const [searchParams, setSearchParams] = useSearchParams()
  const navigate = useNavigate()
  const location = useLocation()
  const value = searchParams.get(param)

  const open = useCallback(
    (id: string) => {
      if (!id || searchParams.get(param) === id) return
      const replacing = searchParams.get(param) != null
      const prevState = asHistoryState(location.state)
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev)
          next.set(param, id)
          return next
        },
        {
          replace: replacing,
          state: {
            ...prevState,
            [OVERLAY_STATE_KEY]: param,
          } satisfies HistoryState,
        },
      )
    },
    [location.state, param, searchParams, setSearchParams],
  )

  const close = useCallback(() => {
    if (searchParams.get(param) == null) return
    const state = asHistoryState(location.state)
    if (state?.[OVERLAY_STATE_KEY] === param) {
      navigate(-1)
      return
    }
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        next.delete(param)
        return next
      },
      { replace: true },
    )
  }, [location.state, navigate, param, searchParams, setSearchParams])

  return { value, open, close } as const
}
