import { describe, expect, it } from 'vitest'
import { persistentChannelName } from './persistentChannelName'

describe('persistent channel names', () => {
  it('counts original UTF-8 bytes including whitespace', () => {
    for (const [raw, bytes, valid] of [
      [' ' + '中'.repeat(84) + '  ', 255, true], [' ' + '中'.repeat(85), 256, false],
      ['🙂'.repeat(63) + '   ', 255, true], ['🙂'.repeat(64), 256, false],
    ] as const) expect(persistentChannelName(raw)).toMatchObject({ bytes, valid })
  })
  it('matches Routing.name trimming without folding case, NUL or BOM', () => {
    expect(persistentChannelName('\u0085Ops\u00a0')).toEqual({ bytes: 7, name: 'Ops', valid: true })
    expect(persistentChannelName('\ufeffops').name).toEqual('\ufeffops')
    for (const name of ['', '\u0085\u202f', 'ops\0']) expect(persistentChannelName(name).valid).toBe(false)
    expect(persistentChannelName('e\u0301').name).not.toBe(persistentChannelName('é').name)
  })
})
