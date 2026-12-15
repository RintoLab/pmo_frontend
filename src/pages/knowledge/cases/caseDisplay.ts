// Presentation only. Links and return anchors always use the complete UUID.
export function shortId(id: string) {
  return id.slice(0, 4) + '…' + id.slice(-8)
}
