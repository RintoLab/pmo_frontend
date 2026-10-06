import { uniqueRefInputs } from '@/lib/conversations'
import { inlineRefToken } from '@/lib/inlineRefs'
import type { MessageRefInput } from '@/types/conversations'

/** 补上外部入口带入的引用，同时保持正文中已有引用的编号。 */
export function withPendingConversationRefs(
  body: string,
  refs: readonly MessageRefInput[],
  pending: readonly MessageRefInput[],
): { body: string; refs: MessageRefInput[] } {
  const additions = uniqueRefInputs([...refs, ...pending]).slice(uniqueRefInputs(refs).length)
  const markers = additions.map((ref, index) => inlineRefToken(refs.length + index, ref.type))
  return {
    body: markers.length > 0 ? `${body}${/\s$/.test(body) ? '' : ' '}${markers.join(' ')}` : body,
    refs: [...refs, ...additions],
  }
}

/** Change a card's suggested action without discarding the user's own draft. */
export function withRequestedPrompt(body: string, prompt: string, previousPrompt?: string): string {
  const remaining = previousPrompt ? body.replace(previousPrompt, '').trim() : body
  return remaining.trim() ? `${remaining}\n\n${prompt}` : prompt
}
