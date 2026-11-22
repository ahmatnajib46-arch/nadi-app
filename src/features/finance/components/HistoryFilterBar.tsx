import { useState } from 'react'

import { shiftMonth, switchPeriodKind, type HistoryFilter } from '@/core/services'
import { Icon } from '@/shared/components/Icon'
import { cn } from '@/shared/utils/cn'
import type { Category } from '@/types/finance'

import { CONTROL_CLASS } from './FormField'

type HistoryFilterBarProps = {
  filter: HistoryFilter
  categories: Category[]
  /** Pesan jika periode khusus tidak valid (mis. tanggal mulai setelah tanggal akhir). */
  periodError: string | null
  onChange: (next: HistoryFilter) => void
}

const CHIP_CLASS =
  'rounded-pill border px-4 py-2 text-sm font-medium transition-colors duration-200 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint'
const ICON_BUTTON_CLASS =
  'grid size-10 shrink-0 place-items-center rounded-full border border-soft-white/15 text-soft-white/80 hover:text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint'

const TYPE_OPTIONS = [
  { id: 'all', label: 'Semua' },
  { id: 'income', label: 'Pemasukan' },
  { id: 'expense', label: 'Pengeluaran' },
] as const

/**
 * Kontrol pencarian, periode, jenis, dan kategori Riwayat (PRD 6.2-6.6). Komponen ini hanya
 * mengubah `HistoryFilter`; penyaringannya dikerjakan `filterTransactions`.
 */
export function HistoryFilterBar({
  filter,
  categories,
  periodError,
  onChange,
}: HistoryFilterBarProps) {
  const [searchOpen, setSearchOpen] = useState(filter.query !== '')
  const { period } = filter
  const month = period.kind === 'month' ? period.month : ''

  const setMonth = (value: string | null) => {
    if (value) onChange({ ...filter, period: { kind: 'month', month: value } })
  }

  const toggleSearch = () => {
    // Menutup pencarian juga mengosongkan kata kunci agar tidak ada filter tersembunyi.
    if (searchOpen) onChange({ ...filter, query: '' })
    setSearchOpen(!searchOpen)
  }

  const setType = (type: HistoryFilter['type']) => {
    const current = categories.find((category) => category.id === filter.categoryId)
    const keepCategory = !current || type === 'all' || current.type === type
    onChange({ ...filter, type, categoryId: keepCategory ? filter.categoryId : 'all' })
  }

  const visibleCategories = categories.filter(
    (category) => filter.type === 'all' || category.type === filter.type,
  )

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div role="group" aria-label="Pemilih periode" className="flex min-w-0 flex-1 gap-2">
          {period.kind === 'month' ? (
            <>
              <button
                type="button"
                aria-label="Bulan sebelumnya"
                onClick={() => setMonth(shiftMonth(month, -1))}
                className={ICON_BUTTON_CLASS}
              >
                <Icon name="chevron-left" />
              </button>
              <input
                type="month"
                aria-label="Pilih bulan dan tahun"
                value={month}
                onChange={(event) => setMonth(event.target.value || null)}
                className={cn(CONTROL_CLASS, 'min-w-0 flex-1 py-2')}
              />
              <button
                type="button"
                aria-label="Bulan berikutnya"
                onClick={() => setMonth(shiftMonth(month, 1))}
                className={ICON_BUTTON_CLASS}
              >
                <Icon name="chevron-right" />
              </button>
            </>
          ) : (
            <>
              <input
                type="date"
                aria-label="Dari tanggal"
                value={period.from}
                onChange={(event) =>
                  onChange({ ...filter, period: { ...period, from: event.target.value } })
                }
                className={cn(CONTROL_CLASS, 'min-w-0 flex-1 py-2')}
              />
              <input
                type="date"
                aria-label="Sampai tanggal"
                value={period.to}
                onChange={(event) =>
                  onChange({ ...filter, period: { ...period, to: event.target.value } })
                }
                className={cn(CONTROL_CLASS, 'min-w-0 flex-1 py-2')}
              />
            </>
          )}
        </div>
        <button
          type="button"
          aria-label="Cari transaksi"
          aria-expanded={searchOpen}
          onClick={toggleSearch}
          className={ICON_BUTTON_CLASS}
        >
          <Icon name="search" />
        </button>
      </div>

      <button
        type="button"
        aria-pressed={period.kind === 'range'}
        onClick={() => onChange({ ...filter, period: switchPeriodKind(period) })}
        className="self-start text-sm font-medium text-soft-mint hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
      >
        {period.kind === 'range' ? 'Pilih per bulan' : 'Pilih rentang tanggal'}
      </button>

      {periodError ? (
        <p role="alert" className="text-sm text-soft-white">
          {periodError}
        </p>
      ) : null}

      {searchOpen ? (
        <input
          type="search"
          aria-label="Cari transaksi"
          placeholder="Cari nama, kategori, nominal, atau catatan"
          value={filter.query}
          onChange={(event) => onChange({ ...filter, query: event.target.value })}
          className={CONTROL_CLASS}
        />
      ) : null}

      <div role="group" aria-label="Filter jenis" className="grid grid-cols-3 gap-2">
        {TYPE_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={filter.type === option.id}
            onClick={() => setType(option.id)}
            className={cn(
              CHIP_CLASS,
              filter.type === option.id
                ? 'border-soft-mint/60 bg-soft-mint/15 text-soft-mint'
                : 'border-soft-white/15 text-muted-sage',
            )}
          >
            {option.label}
          </button>
        ))}
      </div>

      <select
        aria-label="Filter kategori"
        value={filter.categoryId}
        onChange={(event) => onChange({ ...filter, categoryId: event.target.value })}
        className={CONTROL_CLASS}
      >
        <option value="all">Semua kategori</option>
        {visibleCategories.map((category) => (
          <option key={category.id} value={category.id}>
            {category.name}
          </option>
        ))}
      </select>
    </div>
  )
}
