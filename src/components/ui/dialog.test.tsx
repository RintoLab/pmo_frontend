import { Children, isValidElement } from 'react'
import { describe, expect, it } from 'vitest'
import { DialogContent, DialogOverlay, DialogPortal } from './dialog'

describe('DialogPortal layer order', () => {
  it('keeps the overlay and content in one stable portal host', () => {
    const overlay = <div key="overlay" data-slot="dialog-overlay" />
    const content = <div key="content" data-slot="dialog-content" />
    const portal = DialogPortal({ children: [overlay, content] })
    const host = Children.only(portal.props.children)

    expect(host.type).toBe('div')
    expect(host.props['data-slot']).toBe('dialog-layer')
    expect(host.props.children).toEqual([overlay, content])
  })

  it.each([false, true])('keeps the backdrop before the card when alongsideChat=%s', (alongsideChat) => {
    const content = DialogContent({ alongsideChat, children: 'Requirement' })
    expect(content.type).toBe(DialogPortal)
    const layers = Children.toArray(content.props.children)
    const first = layers[0]
    const last = layers.at(-1)

    expect(isValidElement(first) && first.type).toBe(DialogOverlay)
    expect(isValidElement(last) && last.type).toBe('div')
    expect(layers).toHaveLength(alongsideChat ? 3 : 2)
  })
})
