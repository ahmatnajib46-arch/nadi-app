import { cn } from '@/shared/utils/cn'
import { formatRupiah } from '@/shared/utils/currency'
import type { Category, Transaction } from '@/types/finance'

type TransactionRowProps = {
  transaction: Transaction
  category: Category | undefined
  /** Teks tambahan setelah nama kategori (mis. jam atau tanggal). */
  meta: string
  /** false = sebelum tanggal mulai pencatatan sehingga tidak masuk saldo. */
  counted?: boolean
}

/**
 * Baris transaksi. Pemasukan memakai Soft Mint, pengeluaran warna teks netral (PRD 6.8);
 * jenis juga ditulis lewat tanda +/− dan teks tersembunyi agar tidak hanya bergantung warna.
 */
export function TransactionRow({
  transaction,
  category,
  meta,
  counted = true,
}: TransactionRowProps) {
  const isIncome = transaction.type === 'income'
  const categoryName = category?.name ?? 'Tanpa kategori'

  return (
    <li className="flex items-center gap-3 py-3">
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full border border-soft-white/10 bg-soft-white/5 text-sm font-semibold uppercase text-soft-white/80"
      >
        {categoryName.charAt(0)}
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-soft-white">{transaction.name}</p>
        <p className="truncate text-xs text-muted-sage">
          {categoryName} · {meta}
          {counted ? '' : ' · tidak dihitung ke saldo'}
        </p>
      </div>
      <p
        className={cn(
          'shrink-0 text-sm font-semibold tabular-nums',
          isIncome ? 'text-soft-mint' : 'text-soft-white',
        )}
      >
        <span className="sr-only">{isIncome ? 'Pemasukan ' : 'Pengeluaran '}</span>
        {isIncome ? '+' : '−'}
        {formatRupiah(transaction.amount)}
      </p>
    </li>
  )
}
