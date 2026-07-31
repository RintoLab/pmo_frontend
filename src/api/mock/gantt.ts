/**
 * 首页甘特橱窗示例数据。
 * 结构对齐 design/05 §9：计划条 + 实际条、σ、关键路径、超期、待确认。
 * GET /iterations/:id/schedule 就绪后替换数据源即可。
 */
import type { GanttSchedule } from '@/types/gantt'

/** 以「今天往前 3 天」为迭代起点，便于实际条看起来在进行中 */
function isoDaysFromToday(offset: number): string {
  const d = new Date()
  d.setHours(12, 0, 0, 0)
  d.setDate(d.getDate() + offset)
  return d.toISOString().slice(0, 10)
}

export function mockHomeGanttSchedule(): GanttSchedule {
  // 迭代已进行到第 6 天（起点 = 今天 − 6）
  const nowDay = 6
  return {
    sample: true,
    iterationName: 'Iteration 3',
    startsOn: isoDaysFromToday(-nowDay),
    endsOn: isoDaysFromToday(14 - nowDay),
    horizonDays: 16,
    boundaryDay: 14,
    bars: [
      {
        id: 't1',
        title: '领域模型定稿',
        depth: 0,
        status: 'done',
        planStart: 0,
        planEnd: 2.5,
        actualStart: 0,
        actualEnd: 3.2,
        sigma: 0.3,
        critical: true,
        unconfirmed: false,
      },
      {
        id: 't2',
        title: '文档 API 与阅读页',
        depth: 0,
        status: 'in_progress',
        planStart: 2.5,
        planEnd: 7,
        actualStart: 3.2,
        actualEnd: nowDay,
        sigma: 0.8,
        critical: true,
        unconfirmed: false,
      },
      {
        id: 't3',
        title: '批注与评审轮次',
        depth: 1,
        status: 'todo',
        planStart: 7,
        planEnd: 10.5,
        actualStart: null,
        actualEnd: null,
        sigma: 1.2,
        critical: true,
        unconfirmed: true,
      },
      {
        id: 't4',
        title: '仓库同步与凭据',
        depth: 0,
        status: 'done',
        planStart: 0.5,
        planEnd: 3,
        actualStart: 0.5,
        actualEnd: 2.8,
        sigma: 0.25,
        critical: false,
        unconfirmed: false,
      },
      {
        id: 't5',
        title: '看板与任务分解',
        depth: 0,
        status: 'todo',
        planStart: 5,
        planEnd: 12,
        actualStart: null,
        actualEnd: null,
        sigma: 2.0,
        critical: false,
        unconfirmed: true,
      },
      {
        id: 't6',
        title: '迭代收尾与复盘',
        depth: 0,
        status: 'todo',
        planStart: 12,
        planEnd: 15.5, // 越过边界 → 超期标红
        actualStart: null,
        actualEnd: null,
        sigma: 0.6,
        critical: true,
        unconfirmed: false,
      },
    ],
  }
}
