import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

import { TRASH_RETENTION_DAYS } from '@/core/services'
import { cn } from '@/shared/utils/cn'
import { formatRupiah } from '@/shared/utils/currency'
import { formatLongDate, formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import type { Category, FinancialProfile, Transaction } from '@/types/finance'

import type { ActionResult } from '../state/financeContext'
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from './FormField'

type TransactionDetailSheetProps = {
  transaction: Transaction
  category: Category | undefined
  profile: FinancialProfile
  onEdit: () => void
  /** Membuka Detail Lengkap (PRD 7.2). */
  onShowFull: () => void
  /** Soft delete lewat service; sheet menutup hanya setelah service mengonfirmasi. */
  onDelete: () => Promise<ActionResult>
  onClose: () => void
}

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

/**
 * Detail ringkas transaksi (PRD 7.1) dengan aksi Edit dan Hapus. Penghapusan meminta
 * konfirmasi (PRD 7.4) dan hanya memindahkan transaksi ke Sampah (soft delete).
 */
export function TransactionDetailSheet({
  transaction,
  category,
  profile,
  onEdit,
  onShowFull,
  onDelete,
  onClose,
}: TransactionDetailSheetProps) {
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const firstActionRef = useRef<HTMLButtonElement>(null)
  const busyRef = useRef(false)
  const [confirming, setConfirming] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const zone = profile.timezone
  const isIncome = transaction.type === 'income'
  const counted = transaction.transactionDate.getTime() >= profile.openingBalanceDate.getTime()

  useEffect(() => {
    firstActionRef.current?.focus()
  }, [confirming])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      if (busyRef.current) return
      if (confirming) setConfirming(false)
      else onClose()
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

  const confirmDelete = async () => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setError(null)
    try {
      const result = await onDelete()
      if (result.ok) {
        onClose()
        return
      }
      setError(result.message)
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const rows: Array<[string, string]> = [
    ['Jenis', isIncome ? 'Pemasukan' : 'Pengeluaran'],
    ['Kategori', category?.name ?? 'Tanpa kategori'],
    [
      'Tanggal dan waktu',
      `${formatLongDate(transaction.transactionDate, zone)}, ${formatTime(transaction.transactionDate, zone)}`,
    ],
    ...(transaction.notes ? ([['Catatan', transaction.notes]] as Array<[string, string]>) : []),
  ]

  return (
    <div
      data-swipe-ignore
      className="absolute inset-0 z-30 flex items-end bg-near-black/70"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !busyRef.current) onClose()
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
            {confirming ? 'Hapus transaksi?' : 'Detail transaksi'}
          </h3>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Tutup"
            className="grid size-9 shrink-0 place-items-center rounded-full border border-soft-white/10 text-soft-white/80 hover:text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint disabled:opacity-60"
          >
            <span aria-hidden="true" className="text-lg leading-none">
              ×
            </span>
          </button>
        </div>

        <p
          data-testid="detail-amount"
          className={cn(
            'mt-4 text-3xl font-semibold tabular-nums tracking-tight',
            isIncome ? 'text-soft-mint' : 'text-soft-white',
          )}
        >
          {isIncome ? '+' : '−'}
          {formatRupiah(transaction.amount)}
        </p>
        <p className="mt-1 text-base font-medium text-soft-white">{transaction.name}</p>

        {confirming ? (
          <div className="mt-4 flex flex-col gap-4">
            <p className="text-sm leading-relaxed text-muted-sage">
              Transaksi ini akan dipindahkan ke Sampah dan tidak lagi dihitung ke saldo maupun
              ringkasan. Kamu dapat memulihkannya selama {TRASH_RETENTION_DAYS} hari.
            </p>
            {error ? (
              <p role="alert" className="rounded-card border border-soft-white/20 p-3 text-sm">
                {error}
              </p>
            ) : null}
            <div className="grid grid-cols-2 gap-3">
              <button
                ref={firstActionRef}
                type="button"
                disabled={busy}
                onClick={() => {
                  setConfirming(false)
                  setError(null)
                }}
                className={SECONDARY_BUTTON_CLASS}
              >
                Batal
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void confirmDelete()}
                className={PRIMARY_BUTTON_CLASS}
              >
                {busy ? 'Menghapus…' : 'Ya, hapus'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <dl className="mt-4 flex flex-col gap-3 text-sm">
              {rows.map(([label, value]) => (
                <div key={label} className="flex flex-col gap-0.5">
                  <dt className="text-xs text-muted-sage">{label}</dt>
                  <dd className="text-soft-white">{value}</dd>
                </div>
              ))}
            </dl>
            {counted ? null : (
              <p className="mt-3 text-xs text-muted-sage">
                Tanggal transaksi ini sebelum tanggal mulai pencatatan (
                {formatShortDate(profile.openingBalanceDate, zone)}), jadi tidak dihitung ke saldo.
              </p>
            )}
            <div className="mt-5 grid grid-cols-2 gap-3">
              <button
                ref={firstActionRef}
                type="button"
                onClick={onEdit}
                className={SECONDARY_BUTTON_CLASS}
              >
                Edit
              </button>
              <button
                type="button"
                onClick={() => setConfirming(true)}
                className={SECONDARY_BUTTON_CLASS}
              >
                Hapus
              </button>
            </div>
            <button
              type="button"
              onClick={onShowFull}
              className="mt-3 w-full rounded-card py-2 text-sm font-medium text-soft-mint hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
            >
              Lihat Detail Lengkap
            </button>
          </>
        )}
      </div>
    </div>
  )
}
