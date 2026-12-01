/** Change a card's suggested action without discarding the user's own draft. */
export function withRequestedPrompt(body: string, prompt: string, previousPrompt?: string): string {
  const remaining = previousPrompt ? body.replace(previousPrompt, '').trim() : body
  return remaining.trim() ? `${remaining}\n\n${prompt}` : prompt
}
