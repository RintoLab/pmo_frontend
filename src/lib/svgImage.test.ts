import { describe, expect, it } from 'vitest'
import { isSvgImage, svgPngFilename } from './svgImage'

describe('SVG image uploads', () => {
  it('recognizes SVG files by MIME type or extension', () => {
    expect(isSvgImage({ name: 'diagram', type: 'image/svg+xml' })).toBe(true)
    expect(isSvgImage({ name: 'diagram.SVG', type: '' })).toBe(true)
    expect(isSvgImage({ name: 'diagram.png', type: 'image/png' })).toBe(false)
  })

  it('uses a PNG filename for the rasterized upload', () => {
    expect(svgPngFilename('architecture.svg')).toBe('architecture.png')
    expect(svgPngFilename('architecture.SVG')).toBe('architecture.png')
    expect(svgPngFilename('.svg')).toBe('image.png')
  })
})
