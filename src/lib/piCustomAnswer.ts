import type { PiAnswerPayload, PiUiRequest } from '@/types/piSession'

// rpiv-ask-user-question's RPC fallback has no structured "other" flag.
// Match its numbered sentinel and option format, never arbitrary last options.
const customPrompts: Record<string, string> = {
  'Type something.': 'Type your answer:',
  输入内容: '输入你的回答：',
  'Escribe algo.': 'Escribe tu respuesta:',
  'Digite algo.': 'Digite sua resposta:',
  'Écrivez quelque chose.': 'Tapez votre réponse :',
  'Введите что-нибудь.': 'Введите свой ответ:',
  'Escreva algo.': 'Escreva a sua resposta:',
  'Введіть щось.': 'Введіть свою відповідь:',
  'Schreibe etwas.': 'Gib deine Antwort ein:',
}

export function piCustomAnswerOption(request: PiUiRequest) {
  if (request.method !== 'select' || request.options.length < 3) return null
  const option = request.options.at(-1)!
  const prefix = `${request.options.length}. `
  if (!option.startsWith(prefix)) return null
  const label = option.slice(prefix.length)
  const prompt = Object.hasOwn(customPrompts, label) ? customPrompts[label] : undefined
  if (!prompt || !request.options.slice(0, -1).every((value, index) =>
    value.startsWith(`${index + 1}. `) && value.includes(' — '),
  )) return null

  // The plugin folds option previews into select titles, but omits them in input.
  const title = request.title.split(/\n\n--- \d+\. [^\n]* preview ---\n/, 1)[0]
  return { option, inputTitle: `${title}\n\n${prompt}` }
}

type AnswerResult = { ok: true } | { ok: false; reason: string }
type InputRequest = Extract<PiUiRequest, { method: 'input' }>
type PendingAnswer = {
  inputTitle: string
  text: string
  ready: boolean
  sending: boolean
  createdAt: number
  input?: InputRequest
}

/** One instance per channel: local drafts never cross topic/session boundaries. */
export class PiCustomAnswerBridge {
  private requests = new Map<string, PiUiRequest>()
  private pending = new Map<string, PendingAnswer>()

  constructor(
    private send: (payload: PiAnswerPayload) => Promise<AnswerResult>,
    private fallback: (request: InputRequest, reason: string) => void,
  ) {}

  receive(request: PiUiRequest): PiUiRequest | null {
    const previous = this.requests.get(request.id)
    if (request.method === 'input' && previous?.method === 'input' && previous.prefill !== undefined) {
      request = { ...request, prefill: previous.prefill }
    }
    this.requests.set(request.id, request)
    if (request.method !== 'input') return request

    const matches = [...this.pending.entries()].filter(([, answer]) =>
      answer.inputTitle === request.title &&
      (answer.input ? answer.input.id === request.id : !previous),
    )
    // Without a parent request ID on the wire, ambiguous matches stay manual.
    if (matches.length !== 1) return request
    const [sourceId, answer] = matches[0]
    answer.input = request
    if (Date.now() - answer.createdAt > 30_000) {
      this.pending.delete(sourceId)
      const prefilled = { ...request, prefill: answer.text }
      this.requests.set(request.id, prefilled)
      return prefilled
    }
    if (answer.ready) void this.submitInput(sourceId, answer)
    return null
  }

  resolved(id: string) {
    this.requests.delete(id)
  }

  reset() {
    this.requests.clear()
    this.pending.clear()
  }

  async answer(payload: PiAnswerPayload): Promise<AnswerResult> {
    if (!('customAnswer' in payload) || payload.customAnswer === undefined) return this.sendAnswer(payload)
    const { customAnswer, ...wire } = payload
    const source = this.requests.get(payload.ui_id)
    const option = source && piCustomAnswerOption(source)
    if (!option || wire.value !== option.option || !customAnswer.trim()) {
      return { ok: false, reason: 'invalid_custom_answer' }
    }
    if (this.pending.has(payload.ui_id)) return { ok: false, reason: 'answer_in_progress' }
    const answer: PendingAnswer = {
      inputTitle: option.inputTitle,
      text: customAnswer,
      ready: false,
      sending: false,
      createdAt: Date.now(),
    }
    // Register before sending: Pi may emit input before the first push is acked.
    this.pending.set(payload.ui_id, answer)
    const result = await this.sendAnswer(wire)
    if (this.pending.get(payload.ui_id) !== answer) return result
    if (!result.ok) {
      this.pending.delete(payload.ui_id)
      if (answer.input) this.showFallback(answer, result.reason)
      return result
    }
    answer.ready = true
    if (answer.input) void this.submitInput(payload.ui_id, answer)
    return result
  }

  private async submitInput(sourceId: string, answer: PendingAnswer) {
    if (!answer.input || answer.sending) return
    answer.sending = true
    const result = await this.sendAnswer({ ui_id: answer.input.id, value: answer.text })
    if (this.pending.get(sourceId) !== answer) return
    this.pending.delete(sourceId)
    if (!result.ok && this.requests.has(answer.input.id)) this.showFallback(answer, result.reason)
  }

  private showFallback(answer: PendingAnswer, reason: string) {
    const request = { ...answer.input!, prefill: answer.text }
    this.requests.set(request.id, request)
    this.fallback(request, reason)
  }

  private async sendAnswer(payload: PiAnswerPayload): Promise<AnswerResult> {
    try {
      return await this.send(payload)
    } catch (error) {
      return { ok: false, reason: error instanceof Error ? error.message : 'answer_failed' }
    }
  }
}
