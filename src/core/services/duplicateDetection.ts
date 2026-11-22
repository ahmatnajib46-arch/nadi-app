import type { Transaction, TransactionType } from '@/types/finance'

/**
 * Deteksi kemungkinan transaksi ganda (PRD 5.4, Spec 7C). Hanya MEMPERINGATKAN: dua transaksi
 * sah dengan nominal sama tetap boleh disimpan, jadi hasilnya tidak pernah menolak apa pun.
 *
 * Dua transaksi dianggap mirip bila jenis dan nominalnya sama DAN salah satu:
 * - waktunya sangat dekat (≤ 5 menit), apa pun namanya (khas klik/Enter berulang), atau
 * - namanya mirip dan waktunya berdekatan (≤ 6 jam).
 */
export const DUPLICATE_STRICT_WINDOW_MS = 5 * 60 * 1000
export const DUPLICATE_SIMILAR_NAME_WINDOW_MS = 6 * 60 * 60 * 1000
export const MAX_DUPLICATE_RESULTS = 3

export type DuplicateCandidate = {
  type: TransactionType
  amount: number
  name: string
  transactionDate: Date
}

const normalizeName = (name: string) =>
  name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()

const wordsOf = (normalized: string) => normalized.split(' ').filter((word) => word.length >= 2)

/** Nama mirip: sama, saling memuat, atau separuh+ kata yang sama. */
export function areNamesSimilar(a: string, b: string): boolean {
  const first = normalizeName(a)
  const second = normalizeName(b)
  if (first === '' || second === '') return false
  if (first === second || first.includes(second) || second.includes(first)) return true

  const firstWords = new Set(wordsOf(first))
  const secondWords = new Set(wordsOf(second))
  if (firstWords.size === 0 || secondWords.size === 0) return false

  let shared = 0
  for (const word of firstWords) if (secondWords.has(word)) shared += 1
  return shared / Math.min(firstWords.size, secondWords.size) > 0.5
}

/** Transaksi aktif yang mirip dengan kandidat, terdekat waktunya lebih dulu. */
export function findPossibleDuplicates(
  candidate: DuplicateCandidate,
  existing: readonly Transaction[],
): Transaction[] {
  const at = candidate.transactionDate.getTime()

  return existing
    .filter((transaction) => {
      if (transaction.deletedAt) return false
      if (transaction.type !== candidate.type || transaction.amount !== candidate.amount) {
        return false
      }

      const distance = Math.abs(transaction.transactionDate.getTime() - at)
      if (distance <= DUPLICATE_STRICT_WINDOW_MS) return true
      return (
        distance <= DUPLICATE_SIMILAR_NAME_WINDOW_MS &&
        areNamesSimilar(transaction.name, candidate.name)
      )
    })
    .sort(
      (a, b) =>
        Math.abs(a.transactionDate.getTime() - at) - Math.abs(b.transactionDate.getTime() - at),
    )
    .slice(0, MAX_DUPLICATE_RESULTS)
}
