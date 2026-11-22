import type { PeriodSummary } from '@/core/services'
import { cn } from '@/shared/utils/cn'
import { formatRupiah } from '@/shared/utils/currency'

/** Ringkasan periode Riwayat (PRD 6.4): total pemasukan, pengeluaran, dan selisih. */
export function HistorySummary({ summary }: { summary: PeriodSummary }) {
  const net = summary.netCashFlow

  return (
    <section
      aria-label="Ringkasan periode"
      className="rounded-card border border-soft-white/10 bg-charcoal/60 p-4"
    >
      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-sage">Pemasukan</dt>
          <dd
            data-testid="period-income"
            className="mt-1 font-semibold tabular-nums text-soft-mint"
          >
            {formatRupiah(summary.totalIncome)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-sage">Pengeluaran</dt>
          <dd
            data-testid="period-expense"
            className="mt-1 font-semibold tabular-nums text-soft-white"
          >
            {formatRupiah(summary.totalExpense)}
          </dd>
        </div>
        <div>
          <dt className="text-xs text-muted-sage">Selisih</dt>
          <dd
            data-testid="period-net"
            className={cn(
              'mt-1 font-semibold tabular-nums',
              net > 0 ? 'text-soft-mint' : 'text-soft-white',
            )}
          >
            {net > 0 ? `+${formatRupiah(net)}` : formatRupiah(net)}
          </dd>
        </div>
      </dl>
    </section>
  )
}
