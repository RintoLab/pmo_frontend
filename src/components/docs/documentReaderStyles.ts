import type { CSSProperties } from 'react'
import { getFontOption } from '@/lib/docFonts'
import type { DocReaderSettings } from '@/lib/docReaderSettings'

export const DOCUMENT_READER_SURFACE_CLASS_NAME =
  'doc-reader w-full min-w-0 bg-background px-5 py-5 sm:px-8 xl:px-10 2xl:px-14'

export function getDocumentReaderStyle(
  settings: Pick<DocReaderSettings, 'body' | 'heading' | 'size' | 'headingSize'>,
): CSSProperties {
  return {
    '--doc-font-body': getFontOption(settings.body).stack ?? undefined,
    '--doc-font-heading': getFontOption(settings.heading).stack ?? undefined,
    '--doc-font-size': `${settings.size}px`,
    '--doc-heading-size': `${settings.headingSize}px`,
  } as CSSProperties
}
