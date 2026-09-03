import { describe, expect, it } from 'vitest'
import {
  SVG_RASTER_LONG_EDGE,
  isSvgImage,
  svgPngFilename,
  svgRasterSize,
} from './svgImage'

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

  it('rasterizes SVGs with a 2K long edge while preserving their aspect ratio', () => {
    expect(SVG_RASTER_LONG_EDGE).toBe(2048)
    expect(svgRasterSize(101, 150)).toEqual({ width: 1379, height: 2048 })
    expect(svgRasterSize(1920, 1080)).toEqual({ width: 2048, height: 1152 })
    expect(svgRasterSize(600, 600)).toEqual({ width: 2048, height: 2048 })
  })

  it('rejects SVGs without usable dimensions', () => {
    expect(() => svgRasterSize(0, 100)).toThrow('SVG has no usable dimensions')
    expect(() => svgRasterSize(Number.NaN, 100)).toThrow('SVG has no usable dimensions')
  })
})
