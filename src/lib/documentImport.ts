export type ParsedImportDocument = {
  title: string
  markdown: string
}

const SUPPORTED_EXTENSIONS = ['.md', '.markdown'] as const

function fileStem(filename: string): string {
  const lower = filename.toLowerCase()
  const extension = SUPPORTED_EXTENSIONS.find((ext) => lower.endsWith(ext))
  const stem = extension ? filename.slice(0, -extension.length) : filename
  return stem.trim() || 'Untitled'
}

function unquoteYamlString(value: string): string {
  const trimmed = value.trim()
  if (trimmed.length >= 2) {
    const first = trimmed[0]
    const last = trimmed[trimmed.length - 1]
    if ((first === '"' && last === '"') || (first === "'" && last === "'")) {
      return trimmed.slice(1, -1).trim()
    }
  }
  return trimmed
}

function stripFrontMatter(source: string): { source: string; title: string | null } {
  if (!source.startsWith('---\n')) return { source, title: null }

  const end = source.indexOf('\n---', 4)
  if (end < 0) return { source, title: null }

  const boundaryEnd = end + 4
  const next = source[boundaryEnd]
  if (next !== undefined && next !== '\n') return { source, title: null }

  const frontMatter = source.slice(4, end)
  const titleLine = frontMatter
    .split('\n')
    .find((line) => /^title\s*:/i.test(line))
  const title = titleLine
    ? unquoteYamlString(titleLine.replace(/^title\s*:/i, '')) || null
    : null

  return {
    source: source.slice(boundaryEnd).replace(/^\n+/, ''),
    title,
  }
}

function extractLeadingTitle(source: string): { source: string; title: string | null } {
  const lines = source.split('\n')
  const firstContentLine = lines.findIndex((line) => line.trim().length > 0)
  if (firstContentLine < 0) return { source: '', title: null }

  const match = lines[firstContentLine].match(/^\s*#\s+(.+?)\s*#*\s*$/)
  if (!match) return { source, title: null }

  lines.splice(firstContentLine, 1)
  return {
    source: lines.join('\n').replace(/^\n+/, ''),
    title: match[1].trim() || null,
  }
}

/** Parse UTF-8 Markdown for the document create API. */
export function parseImportDocument(
  source: string,
  filename: string,
): ParsedImportDocument {
  const normalized = source
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
  const withoutFrontMatter = stripFrontMatter(normalized)
  const withoutHeading = extractLeadingTitle(withoutFrontMatter.source)

  return {
    title: withoutFrontMatter.title ?? withoutHeading.title ?? fileStem(filename),
    markdown: withoutHeading.source.trim(),
  }
}

/** D2 keeps the source verbatim; the filename is just an editable title default. */
export function parseNativeDocumentImport(source: string, filename: string): ParsedImportDocument {
  return { title: fileStem(filename), markdown: source }
}

export function isSupportedImportFile(filename: string): boolean {
  const lower = filename.toLowerCase()
  return SUPPORTED_EXTENSIONS.some((extension) => lower.endsWith(extension))
}
