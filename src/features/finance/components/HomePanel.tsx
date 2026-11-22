import { formatRupiah } from '@/shared/utils/currency'
import { formatMonthYear, formatShortDate, formatTime } from '@/shared/utils/dateFormat'
import { cn } from '@/shared/utils/cn'
import type { Transaction } from '@/types/finance'

import type { FinanceData } from '../state/financeContext'
import { PRIMARY_BUTTON_CLASS, SECONDARY_BUTTON_CLASS } from './FormField'
import { TransactionRow } from './TransactionRow'

type HomePanelProps = {
  data: FinanceData
  onRecord: () => void
  onOpenScan: () => void
  onOpenHistory: () => void
  /** Menekan transaksi terbaru membuka detail (edit/hapus). */
  onSelect: (transaction: Transaction) => void
}

function signedRupiah(amount: number): string {
  if (amount > 0) return `+${formatRupiah(amount)}`
  return formatRupiah(amount)
}

/** Beranda Finance: saldo, aksi utama, ringkasan bulan berjalan, dan transaksi terbaru. */
export function HomePanel({ data, onRecord, onOpenScan, onOpenHistory, onSelect }: HomePanelProps) {
  const { profile, balance, month, transactions, categories } = data
  const latest = transactions[0]
  const latestCategory = latest ? categories.find((c) => c.id === latest.categoryId) : undefined
  const zone = profile.timezone

  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label="Saldo saat ini"
        className="relative overflow-hidden rounded-card border border-soft-white/10 bg-linear-to-br from-deep-emerald/60 to-dark-forest p-5 shadow-card"
      >
        <p className="text-xs font-medium uppercase tracking-[0.18em] text-soft-white/70">
          Saldo saat ini
        </p>
        <p
          data-testid="current-balance"
          className="mt-2 text-3xl font-semibold tabular-nums tracking-tight text-soft-white"
        >
          {formatRupiah(balance.currentBalance)}
        </p>
        <p className="mt-2 text-xs text-soft-white/70">
          Saldo awal {formatRupiah(balance.openingBalance)} sejak{' '}
          {formatShortDate(balance.openingBalanceDate, zone)}
        </p>
      </section>

      <div className="grid grid-cols-2 gap-3">
        <button type="button" onClick={onRecord} className={PRIMARY_BUTTON_CLASS}>
          Catat Transaksi
        </button>
        <button type="button" onClick={onOpenScan} className={SECONDARY_BUTTON_CLASS}>
          Scan Nota
        </button>
      </div>

      <section
        aria-label="Ringkasan bulan ini"
        className="rounded-card border border-soft-white/10 bg-charcoal/60 p-4"
      >
        <h3 className="text-sm font-semibold text-soft-white">
          Bulan ini
          <span className="ml-2 font-normal text-muted-sage">
            {formatMonthYear(month.range.start, zone)}
          </span>
        </h3>
        <dl className="mt-3 grid grid-cols-3 gap-2 text-sm">
          <div>
            <dt className="text-xs text-muted-sage">Pemasukan</dt>
            <dd
              data-testid="month-income"
              className="mt-1 font-semibold tabular-nums text-soft-mint"
            >
              {formatRupiah(month.summary.totalIncome)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-sage">Pengeluaran</dt>
            <dd
              data-testid="month-expense"
              className="mt-1 font-semibold tabular-nums text-soft-white"
            >
              {formatRupiah(month.summary.totalExpense)}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-sage">Arus kas bersih</dt>
            <dd
              data-testid="month-net"
              className={cn(
                'mt-1 font-semibold tabular-nums',
                month.summary.netCashFlow > 0 ? 'text-soft-mint' : 'text-soft-white',
              )}
            >
              {signedRupiah(month.summary.netCashFlow)}
            </dd>
          </div>
        </dl>
      </section>

      <section
        aria-label="Transaksi terbaru"
        className="rounded-card border border-soft-white/10 bg-charcoal/60 px-4 pb-1 pt-4"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-soft-white">Transaksi terbaru</h3>
          {latest ? (
            <button
              type="button"
              onClick={onOpenHistory}
              className="text-xs font-medium text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
            >
              Lihat Semua
            </button>
          ) : null}
        </div>
        {latest ? (
          <ul>
            <TransactionRow
              transaction={latest}
              category={latestCategory}
              meta={`${formatShortDate(latest.transactionDate, zone)}, ${formatTime(latest.transactionDate, zone)}`}
              onSelect={() => onSelect(latest)}
            />
          </ul>
        ) : (
          <p className="py-4 text-sm leading-relaxed text-muted-sage">
            Belum ada transaksi. Catat pemasukan atau pengeluaran pertamamu.
          </p>
        )}
      </section>
    </div>
  )
}
