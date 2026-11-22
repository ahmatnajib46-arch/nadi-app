import { useMemo, useState } from 'react'

import { TRASH_RETENTION_DAYS } from '@/core/services'
import { formatRupiah } from '@/shared/utils/currency'
import { formatShortDate } from '@/shared/utils/dateFormat'

import type { ActionResult, FinanceData } from '../state/financeContext'
import { SECONDARY_BUTTON_CLASS } from './FormField'

type TrashPanelProps = {
  data: FinanceData
  /** Memulihkan lewat service; hasilnya menentukan pesan yang tampil. */
  onRestore: (id: string) => Promise<ActionResult>
}

const DAY_MS = 24 * 60 * 60 * 1000

/** Sampah (PRD 7.4): transaksi terhapus yang masih dapat dipulihkan selama 30 hari. */
export function TrashPanel({ data, onRestore }: TrashPanelProps) {
  const { profile, trash, categories } = data
  const zone = profile.timezone
  const [pendingId, setPendingId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const restorable = useMemo(() => trash.filter((item) => item.isRestorable), [trash])
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )

  const handleRestore = async (id: string) => {
    if (pendingId) return
    setPendingId(id)
    setError(null)
    try {
      const result = await onRestore(id)
      if (!result.ok) setError(result.message)
    } finally {
      setPendingId(null)
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <p className="px-1 text-xs leading-relaxed text-muted-sage">
        Transaksi di Sampah tidak dihitung ke saldo dan ringkasan. Kamu dapat memulihkannya selama{' '}
        {TRASH_RETENTION_DAYS} hari sejak dihapus.
      </p>

      {error ? (
        <p role="alert" className="rounded-card border border-soft-white/20 p-3 text-sm">
          {error}
        </p>
      ) : null}

      {restorable.length === 0 ? (
        <section className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card">
          <h3 className="text-base font-semibold text-soft-white">Sampah kosong</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-sage">
            Transaksi yang kamu hapus akan muncul di sini.
          </p>
        </section>
      ) : (
        <ul
          aria-label="Transaksi di Sampah"
          className="divide-y divide-soft-white/5 rounded-card border border-soft-white/10 bg-charcoal/60 px-4"
        >
          {restorable.map(({ transaction, restorableUntil }) => {
            const daysLeft = Math.max(
              1,
              Math.ceil((restorableUntil.getTime() - Date.now()) / DAY_MS),
            )
            const categoryName = categoryById.get(transaction.categoryId)?.name ?? 'Tanpa kategori'

            return (
              <li key={transaction.id} className="flex items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-soft-white">{transaction.name}</p>
                  <p className="text-xs leading-relaxed text-muted-sage">
                    {categoryName} · dihapus{' '}
                    {transaction.deletedAt ? formatShortDate(transaction.deletedAt, zone) : ''} ·
                    sisa {daysLeft} hari
                  </p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1.5">
                  <p className="text-sm font-semibold tabular-nums text-soft-white">
                    <span className="sr-only">
                      {transaction.type === 'income' ? 'Pemasukan ' : 'Pengeluaran '}
                    </span>
                    {transaction.type === 'income' ? '+' : '−'}
                    {formatRupiah(transaction.amount)}
                  </p>
                  <button
                    type="button"
                    disabled={pendingId !== null}
                    onClick={() => void handleRestore(transaction.id)}
                    aria-label={`Pulihkan ${transaction.name}`}
                    className={`${SECONDARY_BUTTON_CLASS} !px-3 !py-1.5 text-xs`}
                  >
                    {pendingId === transaction.id ? 'Memulihkan…' : 'Pulihkan'}
                  </button>
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
