import { useMemo } from 'react'

import { formatRupiah } from '@/shared/utils/currency'
import { formatLongDate, formatShortDate, formatTime } from '@/shared/utils/dateFormat'

import { buildHistoryGroups } from '../lib/history'
import type { FinanceData } from '../state/financeContext'
import { PRIMARY_BUTTON_CLASS } from './FormField'
import { TransactionRow } from './TransactionRow'

type HistoryPanelProps = {
  data: FinanceData
  onRecord: () => void
}

/**
 * Riwayat transaksi (PRD 6): dikelompokkan per tanggal, terbaru di atas. Saldo Awal tampil
 * sebagai entri khusus pada tanggal mulai, bukan sebagai pemasukan.
 */
export function HistoryPanel({ data, onRecord }: HistoryPanelProps) {
  const { profile, transactions, categories } = data
  const groups = useMemo(() => buildHistoryGroups(transactions, profile), [transactions, profile])
  const categoryById = useMemo(
    () => new Map(categories.map((category) => [category.id, category])),
    [categories],
  )
  const zone = profile.timezone

  return (
    <div className="flex flex-col gap-4">
      {transactions.length === 0 ? (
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

      {groups.map((group) => {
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
