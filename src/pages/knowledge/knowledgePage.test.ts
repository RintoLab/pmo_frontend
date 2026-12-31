import { expect, it } from 'vitest'
import { translate } from '@/i18n'
import { updateLabel } from './knowledgePage'

it.each([
  ['2027-01-03', '今天'], ['2027-01-02', '昨天'], ['2027-01-01', '前天'],
  ['2026-12-31', '一周内'], ['2026-12-28', '一周内'], ['2026-12-27', '12-27'],
  ['2026-01-04', '01-04'], ['2026-01-03', '2026-01-03'],
])('uses local calendar days and anniversaries for %s', (date, expected) => {
  expect(updateLabel(new Date(date + 'T23:59:00').getTime(), '2027-01-03', key => translate('zh-CN', key))).toBe(expected)
})
