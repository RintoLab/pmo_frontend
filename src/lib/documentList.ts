import type { Document } from '@/types/docs'
import { documentTitle } from '@/types/docs'

function documentTime(document: Document): number {
  const value =
    document.latest_revision.inserted_at ??
    document.updated_at ??
    document.inserted_at
  if (!value) return Number.NEGATIVE_INFINITY
  const timestamp = Date.parse(value)
  return Number.isNaN(timestamp) ? Number.NEGATIVE_INFINITY : timestamp
}

export function filterAndSortDocuments(
  documents: Document[],
  titleQuery: string,
): Document[] {
  const normalizedQuery = titleQuery.trim().toLocaleLowerCase()

  return documents
    .filter((document) =>
      normalizedQuery
        ? documentTitle(document).toLocaleLowerCase().includes(normalizedQuery)
        : true,
    )
    .sort((left, right) => {
      const pinDifference = Number(right.pin === true) - Number(left.pin === true)
      if (pinDifference !== 0) return pinDifference
      const timeDifference = documentTime(right) - documentTime(left)
      if (timeDifference !== 0) return timeDifference
      return documentTitle(left).localeCompare(documentTitle(right))
    })
}
