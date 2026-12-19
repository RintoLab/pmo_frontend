import { beforeEach, describe, expect, it } from 'vitest'
import {
  getCaseInvalidationVersion,
  getCaseListInvalidationVersion,
  getKnowledgeCaseContextInvalidationVersion,
  invalidateCaseDeleted,
  invalidateCaseLabels,
  invalidateCaseLink,
  invalidateCaseList,
  invalidateCaseMutation,
  invalidateKnowledgeCaseLink,
  resetCaseInvalidationForTests,
} from './useCaseInvalidation'
import { buildCaseReturnState, isSafeReturnPath, readCaseReturnTarget } from '@/lib/cases/returnLocation'

describe('useCaseInvalidation', () => {
  beforeEach(() => resetCaseInvalidationForTests())

  it('isolates scoped invalidation channels and bumps both ends on case-to-case links', () => {
    invalidateCaseList()
    expect(getCaseListInvalidationVersion()).toBe(1)
    expect(getCaseInvalidationVersion('c1')).toBe(0)

    invalidateCaseLabels('c1')
    expect(getCaseListInvalidationVersion()).toBe(2)
    expect(getCaseInvalidationVersion('c1')).toBe(1)
    expect(getKnowledgeCaseContextInvalidationVersion('fact', 'f1')).toBe(0)

    invalidateKnowledgeCaseLink('c1', 'fact', 'f1')
    expect(getCaseInvalidationVersion('c1')).toBe(2)
    expect(getKnowledgeCaseContextInvalidationVersion('fact', 'f1')).toBe(1)
    expect(getKnowledgeCaseContextInvalidationVersion('habit', 'h1')).toBe(0)

    invalidateCaseLink('c1', 'c2')
    expect(getCaseInvalidationVersion('c1')).toBe(3)
    expect(getCaseInvalidationVersion('c2')).toBe(1)

    invalidateCaseMutation('c1')
    expect(getCaseListInvalidationVersion()).toBe(3)
    expect(getCaseInvalidationVersion('c1')).toBe(4)
    expect(getKnowledgeCaseContextInvalidationVersion('fact', 'f1')).toBe(2)
    expect(getKnowledgeCaseContextInvalidationVersion('habit', 'h1')).toBe(1)

    invalidateCaseDeleted('c2')
    expect(getCaseListInvalidationVersion()).toBe(4)
    expect(getCaseInvalidationVersion('c2')).toBe(2)
    expect(getKnowledgeCaseContextInvalidationVersion('habit', 'h1')).toBe(2)
  })
})

describe('returnLocation', () => {
  it('preserves valid in-app knowledge return URLs and rejects external or protocol-relative paths', () => {
    expect(isSafeReturnPath('/facts?fact=123&review=456')).toBe(true)
    expect(isSafeReturnPath('//evil.example/phish')).toBe(false)
    expect(isSafeReturnPath('https://evil.example')).toBe(false)
    expect(isSafeReturnPath('/\\evil.example')).toBe(false)

    const state = buildCaseReturnState('/habits/abc', '?view=history', 'Habit A')
    expect(readCaseReturnTarget(state)).toEqual({
      to: '/habits/abc?view=history',
      label: 'Habit A',
      isCustom: true,
    })
    expect(readCaseReturnTarget({ returnTo: '//evil.example' })).toEqual({
      to: '/cases',
      label: null,
      isCustom: false,
    })
  })
})
