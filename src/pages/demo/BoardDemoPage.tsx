import { useMemo, useState } from 'react'
import { mockBoardCardsById, mockProjectBoard } from '@/api/mock/board'
import { TaskBoard } from '@/components/board/TaskBoard'
import { TaskCardDetail } from '@/components/board/TaskCardDetail'
import { useI18n } from '@/i18n/context'

/**
 * 看板体验页（本地 mock，不持久化）。
 * 后端状态机尚无 backlog，用示例数据演示「待规划」列：
 * 默认隐藏，表头开关可打开，可见性持久化到 localStorage。
 */
export function BoardDemoPage() {
  const { t } = useI18n()
  const board = useMemo(() => mockProjectBoard(), [])
  const cardsById = useMemo(() => mockBoardCardsById(), [])
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null)

  return (
    <div className="flex flex-col gap-3">
      <p className="text-[0.9rem] text-muted-foreground">
        {t('board.sample')} · /demo/board
      </p>
      <TaskBoard board={board} onOpenCard={setSelectedTaskId} />
      <TaskCardDetail
        card={selectedTaskId ? (cardsById.get(selectedTaskId) ?? null) : null}
        cardsById={cardsById}
        onClose={() => setSelectedTaskId(null)}
        onOpenCard={setSelectedTaskId}
      />
    </div>
  )
}
