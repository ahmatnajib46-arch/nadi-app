import { useMemo, useState } from 'react'

import {
  filterTransactions,
  resolvePeriodBounds,
  shouldShowOpeningBalance,
  summarizeHistoryPeriod,
  type HistoryFilter,
} from '@/core/services'
import { formatRupiah } from '@/shared/utils/currency'
import { formatLongDate, formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import { cn } from '@/shared/utils/cn'
import { toDateInputValue } from '@/shared/utils/timezone'
import type { Transaction } from '@/types/finance'

import { buildHistoryGroups } from '../lib/history'
import type { ActionResult, FinanceData } from '../state/financeContext'
import { ExportPanel } from './ExportPanel'
import { PRIMARY_BUTTON_CLASS } from './FormField'
import { HistoryFilterBar } from './HistoryFilterBar'
import { HistorySummary } from './HistorySummary'
import { TransactionRow } from './TransactionRow'
import { TrashPanel } from './TrashPanel'

type HistoryPanelProps = {
  data: FinanceData
  onRecord: () => void
  /** Menekan transaksi membuka detail (edit/hapus). */
  onSelect: (transaction: Transaction) => void
  onRestore: (id: string) => Promise<ActionResult>
}

/**
 * Riwayat transaksi (PRD 6): dikelompokkan per tanggal, terbaru di atas. Saldo Awal tampil
 * sebagai entri khusus pada tanggal mulai, bukan sebagai pemasukan.
 */
export function HistoryPanel({ data, onRecord, onSelect, onRestore }: HistoryPanelProps) {
  const { profile, transactions, categories } = data
  const zone = profile.timezone
  const [filter, setFilter] = useState<HistoryFilter>(() => ({
    period: { kind: 'month', month: toDateInputValue(new Date(), zone).slice(0, 7) },
    type: 'all',
    categoryId: 'all',
    query: '',
  }))
  // Tanpa transaksi tidak ada yang disaring: tampilan kosong + Saldo Awal tetap seperti semula.
  const hasTransactions = transactions.length > 0
  const periodValid = resolvePeriodBounds(filter.period, zone) !== null
  const hasCriteria =
    filter.query.trim() !== '' || filter.type !== 'all' || filter.categoryId !== 'all'
  const summary = useMemo(
    () => summarizeHistoryPeriod(profile, transactions, filter.period),
    [profile, transactions, filter.period],
  )
  const groups = useMemo(() => {
    if (!hasTransactions) return buildHistoryGroups(transactions, profile)
    const visible = filterTransactions(transactions, filter, categories, zone)
    return buildHistoryGroups(visible, profile, shouldShowOpeningBalance(profile, filter))
  }, [hasTransactions, transactions, profile, filter, categories, zone])
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const [view, setView] = useState<'history' | 'trash'>('history')
  const trashCount = data.trash.filter((item) => item.isRestorable).length
  const views = [
    { id: 'history', label: 'Riwayat' },
    { id: 'trash', label: trashCount > 0 ? `Sampah (${trashCount})` : 'Sampah' },
  ] as const

  return (
    <div className="flex flex-col gap-4">
      <div role="group" aria-label="Tampilan riwayat" className="grid grid-cols-2 gap-2">
        {views.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={view === option.id}
            onClick={() => setView(option.id)}
            className={cn(
              'rounded-pill border px-4 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint',
              view === option.id
                ? 'border-soft-mint/60 bg-soft-mint/15 text-soft-mint'
                : 'border-soft-white/15 text-muted-sage',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      {view === 'trash' ? <TrashPanel data={data} onRestore={onRestore} /> : null}

      {view === 'history' && hasTransactions ? (
        <HistoryFilterBar
          filter={filter}
          categories={categories}
          periodError={
            periodValid
              ? null
              : 'Pilih tanggal mulai dan akhir yang valid; tanggal mulai tidak boleh setelah tanggal akhir.'
          }
          onChange={setFilter}
        />
      ) : null}

      {view === 'history' && hasTransactions && summary ? (
        <HistorySummary summary={summary} />
      ) : null}

      {view === 'history' && hasTransactions ? (
        <ExportPanel filter={filter} periodValid={periodValid} />
      ) : null}

      {view === 'history' && hasTransactions && periodValid && groups.length === 0 ? (
        <section className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card">
          <h3 className="text-base font-semibold text-soft-white">Transaksi tidak ditemukan</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-sage">
            {hasCriteria
              ? 'Tidak ada transaksi yang cocok dengan pencarian atau filter pada periode ini.'
              : 'Belum ada transaksi pada periode ini.'}
          </p>
        </section>
      ) : null}

      {view === 'history' && transactions.length === 0 ? (
        <section className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card">
          <h3 className="text-base font-semibold text-soft-white">Belum ada transaksi</h3>
          <p className="mt-1.5 text-sm leading-relaxed text-muted-sage">
            Pemasukan dan pengeluaran yang kamu catat akan muncul di sini, dikelompokkan per
            tanggal.
          </p>
          <button type="button" onClick={onRecord} className={`${PRIMARY_BUTTON_CLASS} mt-4`}>
            Catat transaksi pertama
          </button>
        </section>
      ) : null}

      {(view === 'history' ? groups : []).map((group) => {
        const headingId = `history-${group.key}`

        return (
          <section key={group.key} aria-labelledby={headingId}>
            <div className="flex items-baseline justify-between gap-3 px-1">
              <h3 id={headingId} className="text-sm font-semibold text-soft-white">
                {formatLongDate(group.date, zone)}
              </h3>
              <p className="text-xs text-muted-sage">
                {group.transactionCount > 0 ? `${group.transactionCount} transaksi` : 'Saldo awal'}
              </p>
            </div>
            <ul className="mt-1 divide-y divide-soft-white/5 rounded-card border border-soft-white/10 bg-charcoal/60 px-4">
              {group.items.map((item) =>
                item.kind === 'transaction' ? (
                  <TransactionRow
                    key={item.transaction.id}
                    transaction={item.transaction}
                    category={categoryById.get(item.transaction.categoryId)}
                    meta={formatTime(item.transaction.transactionDate, zone)}
                    counted={item.counted}
                    onSelect={() => onSelect(item.transaction)}
                  />
                ) : (
                  <li key="opening" className="flex items-center gap-3 py-3">
                    <span
                      aria-hidden="true"
                      className="grid size-10 shrink-0 place-items-center rounded-full border border-soft-mint/20 bg-soft-mint/10 text-sm font-semibold text-soft-mint"
                    >
                      S
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-soft-white">Saldo Awal</p>
                      <p className="text-xs leading-relaxed text-muted-sage">
                        Mulai pencatatan {formatShortDate(item.date, zone)} · bukan pemasukan
                      </p>
                    </div>
                    <p className="shrink-0 text-sm font-semibold tabular-nums text-soft-white">
                      {formatRupiah(item.amount)}
                    </p>
                  </li>
                ),
              )}
            </ul>
          </section>
        )
      })}
    </div>
  )
}
