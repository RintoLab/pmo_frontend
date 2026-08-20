import {
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
  type UIEventHandler,
  type WheelEventHandler,
} from 'react'

const BOTTOM_TOLERANCE_PX = 2
const SCROLL_DIRECTION_EPSILON_PX = 0.5

function isAtBottom(element: HTMLElement): boolean {
  return element.scrollHeight - element.scrollTop - element.clientHeight <= BOTTOM_TOLERANCE_PX
}

/**
 * 聊天消息区的「追新」状态：默认贴底，用户向上滚动后暂停，回到底部后恢复。
 */
export function useFollowLatest(content: unknown) {
  const scrollRef = useRef<HTMLDivElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const followingRef = useRef(true)
  const lastScrollTopRef = useRef(0)
  const [isFollowingLatest, setIsFollowingLatest] = useState(true)

  const setFollowing = useCallback((following: boolean) => {
    followingRef.current = following
    setIsFollowingLatest((current) => (current === following ? current : following))
  }, [])

  const scrollToLatest = useCallback(() => {
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    lastScrollTopRef.current = element.scrollTop
  }, [])

  const followLatest = useCallback(() => {
    setFollowing(true)
    scrollToLatest()
  }, [scrollToLatest, setFollowing])

  const onScroll = useCallback<UIEventHandler<HTMLDivElement>>(
    (event) => {
      const element = event.currentTarget
      const scrollTop = element.scrollTop
      const scrollingUp =
        scrollTop < lastScrollTopRef.current - SCROLL_DIRECTION_EPSILON_PX
      lastScrollTopRef.current = scrollTop

      if (scrollingUp) setFollowing(false)
      else if (isAtBottom(element)) setFollowing(true)
    },
    [setFollowing],
  )

  const onWheel = useCallback<WheelEventHandler<HTMLDivElement>>(
    (event) => {
      if (event.deltaY < 0 && event.currentTarget.scrollTop > 0) {
        setFollowing(false)
      }
    },
    [setFollowing],
  )

  useLayoutEffect(() => {
    if (followingRef.current) scrollToLatest()
  }, [content, scrollToLatest])

  useLayoutEffect(() => {
    const scrollElement = scrollRef.current
    const contentElement = contentRef.current
    if (!scrollElement || !contentElement || typeof ResizeObserver === 'undefined') return

    const observer = new ResizeObserver(() => {
      if (followingRef.current) scrollToLatest()
      else if (isAtBottom(scrollElement)) setFollowing(true)
    })
    observer.observe(scrollElement)
    observer.observe(contentElement)
    return () => observer.disconnect()
  }, [scrollToLatest, setFollowing])

  return {
    scrollRef,
    contentRef,
    isFollowingLatest,
    onScroll,
    onWheel,
    followLatest,
  }
}
