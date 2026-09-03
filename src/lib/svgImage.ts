const SVG_MIME_TYPE = 'image/svg+xml'
const PNG_MIME_TYPE = 'image/png'
const MAX_IMAGE_DIMENSION = 8_000
export const SVG_RASTER_LONG_EDGE = 2_048

const unsafeElements =
  'script, foreignObject, iframe, object, embed, audio, video'

function isSafeEmbeddedReference(value: string): boolean {
  const normalized = value.trim()
  return (
    normalized === '' ||
    normalized.startsWith('#') ||
    /^data:image\/(?:png|jpeg|gif|webp);base64,/i.test(normalized)
  )
}

function hasUnsafeCssReference(value: string): boolean {
  if (/@import|expression\s*\(|javascript:/i.test(value)) return true

  for (const match of value.matchAll(/url\(\s*(['"]?)(.*?)\1\s*\)/gi)) {
    if (!isSafeEmbeddedReference(match[2] ?? '')) return true
  }

  return false
}

function sanitizeSvg(source: string): string {
  const document = new DOMParser().parseFromString(source, SVG_MIME_TYPE)
  const root = document.documentElement
  if (
    root.localName !== 'svg' ||
    document.querySelector('parsererror') !== null
  ) {
    throw new Error('Invalid SVG image')
  }

  for (const element of document.querySelectorAll(unsafeElements)) {
    element.remove()
  }

  for (const element of document.querySelectorAll('*')) {
    for (const attribute of Array.from(element.attributes)) {
      const name = attribute.name.toLowerCase()
      if (name.startsWith('on')) {
        element.removeAttribute(attribute.name)
        continue
      }
      if (
        (name === 'href' || name === 'xlink:href') &&
        !isSafeEmbeddedReference(attribute.value)
      ) {
        element.removeAttribute(attribute.name)
        continue
      }
      if (
        (name === 'src' && !isSafeEmbeddedReference(attribute.value)) ||
        hasUnsafeCssReference(attribute.value)
      ) {
        element.removeAttribute(attribute.name)
      }
    }

    if (
      element.localName === 'style' &&
      hasUnsafeCssReference(element.textContent ?? '')
    ) {
      element.remove()
    }
  }

  if (!root.hasAttribute('xmlns')) {
    root.setAttribute('xmlns', 'http://www.w3.org/2000/svg')
  }

  return new XMLSerializer().serializeToString(root)
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image()
    image.decoding = 'async'
    image.onload = () => resolve(image)
    image.onerror = () => reject(new Error('Unable to render SVG image'))
    image.src = url
  })
}

function canvasPng(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob)
      else reject(new Error('Unable to encode SVG image'))
    }, PNG_MIME_TYPE)
  })
}

export function isSvgImage(file: Pick<File, 'name' | 'type'>): boolean {
  return (
    file.type.toLowerCase() === SVG_MIME_TYPE ||
    file.name.toLowerCase().endsWith('.svg')
  )
}

export function svgPngFilename(filename: string): string {
  const stem = filename.replace(/\.svg$/i, '') || 'image'
  return `${stem}.png`
}

export function svgRasterSize(width: number, height: number): {
  width: number
  height: number
} {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    throw new Error('SVG has no usable dimensions')
  }

  const scale = SVG_RASTER_LONG_EDGE / Math.max(width, height)
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  }
}

export async function prepareImageUpload(file: File): Promise<File> {
  if (!isSvgImage(file)) return file

  const sanitized = sanitizeSvg(await file.text())
  const svgBlob = new Blob([sanitized], { type: SVG_MIME_TYPE })
  const objectUrl = URL.createObjectURL(svgBlob)

  try {
    const image = await loadImage(objectUrl)
    const sourceWidth = Math.ceil(image.naturalWidth)
    const sourceHeight = Math.ceil(image.naturalHeight)
    if (sourceWidth > MAX_IMAGE_DIMENSION || sourceHeight > MAX_IMAGE_DIMENSION) {
      throw new Error('SVG dimensions exceed the upload limit')
    }
    const { width, height } = svgRasterSize(sourceWidth, sourceHeight)

    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is unavailable')
    context.drawImage(image, 0, 0, width, height)

    const png = await canvasPng(canvas)
    return new File([png], svgPngFilename(file.name), {
      type: PNG_MIME_TYPE,
      lastModified: file.lastModified,
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}
