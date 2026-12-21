// Match Elixir String.trim/1 (Unicode White_Space, not JS trim's BOM handling).
export function persistentChannelName(raw: string) {
  const bytes = new TextEncoder().encode(raw).length
  const name = raw.replace(/^\p{White_Space}+|\p{White_Space}+$/gu, '')
  return { bytes, name, valid: bytes <= 255 && name.length > 0 && !raw.includes('\0') }
}
