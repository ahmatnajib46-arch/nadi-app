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
  /** Jika diberikan, baris dapat ditekan (membuka detail transaksi). */
  onSelect?: () => void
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
  onSelect,
}: TransactionRowProps) {
  const isIncome = transaction.type === 'income'
  const categoryName = category?.name ?? 'Tanpa kategori'

  const content = (
    <>
      <span
        aria-hidden="true"
        className="grid size-10 shrink-0 place-items-center rounded-full border border-soft-white/10 bg-soft-white/5 text-sm font-semibold uppercase text-soft-white/80"
      >
        {categoryName.charAt(0)}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-soft-white">
          {transaction.name}
        </span>
        <span className="block truncate text-xs text-muted-sage">
          {categoryName} · {meta}
          {counted ? '' : ' · tidak dihitung ke saldo'}
        </span>
      </span>
      <span
        className={cn(
          'shrink-0 text-sm font-semibold tabular-nums',
          isIncome ? 'text-soft-mint' : 'text-soft-white',
        )}
      >
        <span className="sr-only">{isIncome ? 'Pemasukan ' : 'Pengeluaran '}</span>
        {isIncome ? '+' : '−'}
        {formatRupiah(transaction.amount)}
      </span>
    </>
  )

  return (
    <li>
      {onSelect ? (
        <button
          type="button"
          onClick={onSelect}
          className="flex w-full items-center gap-3 rounded-card py-3 text-left transition-colors duration-200 hover:bg-soft-white/5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
        >
          {content}
        </button>
      ) : (
        <div className="flex items-center gap-3 py-3">{content}</div>
      )}
    </li>
  )
}
