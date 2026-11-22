import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

import { cn } from '@/shared/utils/cn'
import { formatRupiah } from '@/shared/utils/currency'
import { formatLongDate, formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import type { Category, FinancialProfile, Transaction } from '@/types/finance'

import { describeTransactionHistory } from '../lib/transactionHistory'
import type { HistoryResult } from '../state/financeContext'
import { SECONDARY_BUTTON_CLASS } from './FormField'

type TransactionFullDetailSheetProps = {
  transaction: Transaction
  categories: Category[]
  profile: FinancialProfile
  /** Membaca log audit transaksi lewat service. */
  loadHistory: (id: string) => Promise<HistoryResult>
  onBack: () => void
  onClose: () => void
}

type HistoryState =
  | { status: 'loading' }
  | { status: 'error'; message: string }
  | { status: 'ready'; result: Extract<HistoryResult, { ok: true }> }

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

const SOURCE_LABEL: Record<Transaction['source'], string> = {
  manual: 'Manual',
  receipt_scan: 'Scan nota',
}

/**
 * Detail Lengkap (PRD 7.2): seluruh informasi transaksi dan riwayat perubahannya. Riwayat
 * berasal dari log audit yang sudah ada, dibaca lewat service.
 */
export function TransactionFullDetailSheet({
  transaction,
  categories,
  profile,
  loadHistory,
  onBack,
  onClose,
}: TransactionFullDetailSheetProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const backRef = useRef<HTMLButtonElement>(null)
  const [history, setHistory] = useState<HistoryState>({ status: 'loading' })

  const zone = profile.timezone
  const isIncome = transaction.type === 'income'
  const categoryName =
    categories.find((category) => category.id === transaction.categoryId)?.name ?? 'Tanpa kategori'

  const fetchHistory = useCallback(
    async (isCurrent: () => boolean) => {
      setHistory({ status: 'loading' })
      const result = await loadHistory(transaction.id)
      if (!isCurrent()) return
      setHistory(
        result.ok ? { status: 'ready', result } : { status: 'error', message: result.message },
      )
    },
    [loadHistory, transaction.id],
  )

  const updatedAtMs = transaction.updatedAt.getTime()
  useEffect(() => {
    let current = true
    void fetchHistory(() => current)
    return () => {
      current = false
    }
    // Dimuat ulang saat transaksi diperbarui agar riwayat selalu mutakhir.
  }, [fetchHistory, updatedAtMs])

  useEffect(() => {
    backRef.current?.focus()
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      onBack()
      return
    }

    if (event.key === 'Tab' && dialogRef.current) {
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  const rows: Array<[string, string]> = [
    ['Jenis', isIncome ? 'Pemasukan' : 'Pengeluaran'],
    ['Nama', transaction.name],
    ['Kategori', categoryName],
    [
      'Tanggal dan waktu',
      `${formatLongDate(transaction.transactionDate, zone)}, ${formatTime(transaction.transactionDate, zone)}`,
    ],
    ['Catatan', transaction.notes || '—'],
    ['Sumber', SOURCE_LABEL[transaction.source]],
  ]

  const entries =
    history.status === 'ready'
      ? describeTransactionHistory(transaction, history.result.logs, categories, zone)
      : []

  return (
    <div
      data-swipe-ignore
      className="absolute inset-0 z-30 flex items-end bg-near-black/70"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onKeyDown={handleKeyDown}
        className="max-h-[92%] w-full overflow-y-auto overscroll-contain rounded-t-sheet border-t border-soft-white/10 bg-charcoal p-5 shadow-sheet"
        style={{ paddingBottom: 'calc(1.25rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex items-start justify-between gap-3">
          <h3 id={titleId} className="text-lg font-semibold text-soft-white">
            Detail lengkap
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-soft-white/10 text-soft-white/80 hover:text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              ×
            </span>
          </button>
        </div>

        <p
          data-testid="full-detail-amount"
          className={cn(
            'mt-4 text-3xl font-semibold tabular-nums tracking-tight',
            isIncome ? 'text-soft-mint' : 'text-soft-white',
          )}
        >
          {isIncome ? '+' : '−'}
          {formatRupiah(transaction.amount)}
        </p>

        <dl className="mt-4 flex flex-col gap-3 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex flex-col gap-0.5">
              <dt className="text-xs text-muted-sage">{label}</dt>
              <dd className="text-soft-white">{value}</dd>
            </div>
          ))}
        </dl>

        <section aria-labelledby={`${titleId}-history`} className="mt-5">
          <h4 id={`${titleId}-history`} className="text-sm font-semibold text-soft-white">
            Riwayat perubahan
          </h4>

          {history.status === 'loading' ? (
            <p role="status" className="mt-2 text-xs text-muted-sage">
              Memuat riwayat…
            </p>
          ) : null}

          {history.status === 'error' ? (
            <div className="mt-2 flex flex-col items-start gap-2">
              <p role="alert" className="text-xs text-muted-sage">
                {history.message}
              </p>
              <button
                type="button"
                onClick={() => void fetchHistory(() => true)}
                className={`${SECONDARY_BUTTON_CLASS} !px-3 !py-1.5 text-xs`}
              >
                Coba lagi
              </button>
            </div>
          ) : null}

          {history.status === 'ready' ? (
            <ol aria-label="Riwayat perubahan" className="mt-2 flex flex-col gap-3">
              {entries.map((entry) => (
                <li
                  key={entry.id}
                  className="border-l border-soft-white/15 pl-3 text-sm text-soft-white"
                >
                  <p className="font-medium">{entry.title}</p>
                  <p className="text-xs text-muted-sage">
                    {formatShortDate(entry.at, zone)}, {formatTime(entry.at, zone)}
                  </p>
                  {entry.changes.length > 0 ? (
                    <ul className="mt-1 flex flex-col gap-0.5 text-xs text-muted-sage">
                      {entry.changes.map((change) => (
                        <li key={change}>{change}</li>
                      ))}
                    </ul>
                  ) : null}
                </li>
              ))}
            </ol>
          ) : null}
        </section>

        <div className="mt-5">
          <button
            ref={backRef}
            type="button"
            onClick={onBack}
            className={`${SECONDARY_BUTTON_CLASS} w-full`}
          >
            Kembali
          </button>
        </div>
      </div>
    </div>
  )
}
