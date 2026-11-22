import { describe, expect, it } from 'vitest'

import { zonedTimeToInstant } from '@/shared/utils/timezone'
import type { Category, Transaction } from '@/types/finance'

import {
  filterTransactions,
  resolvePeriodBounds,
  shiftMonth,
  shouldShowOpeningBalance,
  summarizeHistoryPeriod,
  switchPeriodKind,
  type HistoryFilter,
  type HistoryPeriod,
} from './historyFilter'

const ZONE = 'Asia/Jakarta'
const at = (month: number, day: number, hour = 12, year = 2026) =>
  zonedTimeToInstant({ year, month, day }, hour, 0, ZONE)

const category = (id: string, name: string, type: 'income' | 'expense'): Category => ({
  id,
  name,
  type,
  icon: id,
  isDefault: true,
  isActive: true,
  createdAt: at(1, 1),
  updatedAt: at(1, 1),
})

const categories = [
  category('food', 'Makanan', 'expense'),
  category('transport', 'Transportasi', 'expense'),
  category('salary', 'Gaji', 'income'),
]

let counter = 0
function tx(overrides: Partial<Transaction> & Pick<Transaction, 'name' | 'transactionDate'>) {
  counter += 1
  return {
    id: `t${counter}`,
    amount: 10_000,
    type: 'expense',
    categoryId: 'food',
    source: 'manual',
    createdAt: overrides.transactionDate,
    updatedAt: overrides.transactionDate,
    ...overrides,
  } satisfies Transaction
}

const sarapan = tx({ name: 'Sarapan nasi uduk', amount: 15_000, transactionDate: at(1, 12, 8) })
const gaji = tx({
  name: 'Gaji Januari',
  amount: 5_000_000,
  type: 'income',
  categoryId: 'salary',
  transactionDate: at(1, 12, 18),
})
const ojek = tx({
  name: 'Ojek',
  amount: 20_000,
  categoryId: 'transport',
  notes: 'ke kantor, bayar pakai OVO',
  transactionDate: at(1, 31, 23),
})
const februari = tx({ name: 'Makan siang', amount: 30_000, transactionDate: at(2, 1, 0) })
const dihapus = tx({
  name: 'Sarapan terhapus',
  transactionDate: at(1, 15),
  deletedAt: at(1, 16),
})
const all = [sarapan, gaji, ojek, februari, dihapus]

const january: HistoryFilter = {
  period: { kind: 'month', month: '2026-01' },
  type: 'all',
  categoryId: 'all',
  query: '',
}
const names = (rows: Transaction[]) => rows.map((row) => row.name)
const run = (filter: Partial<HistoryFilter>) =>
  names(filterTransactions(all, { ...january, ...filter }, categories, ZONE))

describe('resolvePeriodBounds', () => {
  it('bulan: awal bulan termasuk, awal bulan berikutnya eksklusif (zona profil)', () => {
    expect(resolvePeriodBounds({ kind: 'month', month: '2026-01' }, ZONE)).toEqual({
      start: at(1, 1, 0),
      end: at(2, 1, 0),
    })
  })

  it('Desember berganti ke Januari tahun berikutnya', () => {
    expect(resolvePeriodBounds({ kind: 'month', month: '2025-12' }, ZONE)?.end).toEqual(at(1, 1, 0))
  })

  it('rentang: tanggal akhir ikut sampai akhir harinya', () => {
    expect(
      resolvePeriodBounds({ kind: 'range', from: '2026-01-10', to: '2026-01-12' }, ZONE),
    ).toEqual({ start: at(1, 10, 0), end: at(1, 13, 0) })
  })

  it.each([
    ['bulan tidak valid', { kind: 'month', month: '2026-13' }],
    ['bulan kosong', { kind: 'month', month: '' }],
    ['rentang terbalik', { kind: 'range', from: '2026-01-12', to: '2026-01-10' }],
    ['rentang belum lengkap', { kind: 'range', from: '2026-01-10', to: '' }],
    ['tanggal tidak ada', { kind: 'range', from: '2026-02-30', to: '2026-03-01' }],
  ] as const)('%s → null', (_label, period) => {
    expect(resolvePeriodBounds(period, ZONE)).toBeNull()
  })

  it('rentang satu hari valid', () => {
    expect(
      resolvePeriodBounds({ kind: 'range', from: '2026-01-10', to: '2026-01-10' }, ZONE),
    ).toEqual({ start: at(1, 10, 0), end: at(1, 11, 0) })
  })
})

describe('filterTransactions', () => {
  it('periode bulan: hanya transaksi bulan itu, batas bulan dihormati', () => {
    expect(run({})).toEqual(['Sarapan nasi uduk', 'Gaji Januari', 'Ojek'])
    expect(run({ period: { kind: 'month', month: '2026-02' } })).toEqual(['Makan siang'])
  })

  it('transaksi yang dihapus tidak pernah muncul', () => {
    expect(run({ query: 'terhapus' })).toEqual([])
    expect(run({})).not.toContain('Sarapan terhapus')
  })

  it('periode rentang khusus', () => {
    expect(run({ period: { kind: 'range', from: '2026-01-12', to: '2026-02-01' } })).toEqual([
      'Sarapan nasi uduk',
      'Gaji Januari',
      'Ojek',
      'Makan siang',
    ])
  })

  it('periode tidak valid menghasilkan daftar kosong', () => {
    expect(run({ period: { kind: 'range', from: '2026-01-12', to: '2026-01-10' } })).toEqual([])
  })

  it('filter jenis', () => {
    expect(run({ type: 'income' })).toEqual(['Gaji Januari'])
    expect(run({ type: 'expense' })).toEqual(['Sarapan nasi uduk', 'Ojek'])
  })

  it('filter kategori', () => {
    expect(run({ categoryId: 'transport' })).toEqual(['Ojek'])
    expect(run({ categoryId: 'food' })).toEqual(['Sarapan nasi uduk'])
  })

  it('pencarian: nama, tanpa peduli huruf besar/kecil dan spasi tepi', () => {
    expect(run({ query: '  UDUK ' })).toEqual(['Sarapan nasi uduk'])
  })

  it('pencarian: nama kategori', () => {
    expect(run({ query: 'transportasi' })).toEqual(['Ojek'])
  })

  it('pencarian: catatan', () => {
    expect(run({ query: 'ovo' })).toEqual(['Ojek'])
  })

  it.each(['20000', '20.000', 'Rp 20.000', 'rp20.000'])('pencarian: nominal "%s"', (query) => {
    expect(run({ query })).toEqual(['Ojek'])
  })

  it('pencarian nominal dicocokkan persis, bukan sebagian angka', () => {
    expect(run({ query: '2000' })).toEqual([])
  })

  it('pencarian + jenis + kategori + periode berlaku bersamaan (AND)', () => {
    expect(run({ query: 'sarapan', type: 'expense', categoryId: 'food' })).toEqual([
      'Sarapan nasi uduk',
    ])
    expect(run({ query: 'sarapan', type: 'income' })).toEqual([])
    expect(run({ query: 'sarapan', categoryId: 'transport' })).toEqual([])
    expect(run({ query: 'makan siang' })).toEqual([])
    expect(run({ query: 'makan siang', period: { kind: 'month', month: '2026-02' } })).toEqual([
      'Makan siang',
    ])
  })

  it('tanpa kriteria selain periode mengembalikan semua transaksi aktif periode itu', () => {
    expect(run({ query: '   ' })).toHaveLength(3)
  })
})

describe('shouldShowOpeningBalance', () => {
  const profile = { openingBalanceDate: at(1, 5, 0), timezone: ZONE }

  it('tampil bila tanggal mulai dalam periode dan tanpa pencarian/filter', () => {
    expect(shouldShowOpeningBalance(profile, january)).toBe(true)
  })

  it('tidak tampil bila periode lain', () => {
    expect(
      shouldShowOpeningBalance(profile, {
        ...january,
        period: { kind: 'month', month: '2026-02' },
      }),
    ).toBe(false)
  })

  it('tampil pada rentang yang memuat tanggal mulai', () => {
    expect(
      shouldShowOpeningBalance(profile, {
        ...january,
        period: { kind: 'range', from: '2026-01-05', to: '2026-01-05' },
      }),
    ).toBe(true)
  })

  it.each([
    ['pencarian', { query: 'saldo' }],
    ['filter jenis', { type: 'income' }],
    ['filter kategori', { categoryId: 'food' }],
  ] as const)('tidak tampil saat ada %s', (_label, change) => {
    expect(shouldShowOpeningBalance(profile, { ...january, ...change })).toBe(false)
  })

  it('tidak tampil bila periode tidak valid', () => {
    expect(
      shouldShowOpeningBalance(profile, {
        ...january,
        period: { kind: 'range', from: '2026-01-10', to: '2026-01-01' },
      }),
    ).toBe(false)
  })
})

describe('shiftMonth dan switchPeriodKind', () => {
  it('menggeser bulan melewati batas tahun', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12')
    expect(shiftMonth('2025-12', 1)).toBe('2026-01')
    expect(shiftMonth('2026-13', 1)).toBeNull()
  })

  it('bulan → rentang awal–akhir bulan (termasuk Februari)', () => {
    expect(switchPeriodKind({ kind: 'month', month: '2026-02' })).toEqual({
      kind: 'range',
      from: '2026-02-01',
      to: '2026-02-28',
    })
  })

  it('rentang → bulan dari tanggal mulai; bila tidak terbaca memakai tanggal akhir', () => {
    expect(switchPeriodKind({ kind: 'range', from: '2026-03-10', to: '2026-04-02' })).toEqual({
      kind: 'month',
      month: '2026-03',
    })
    expect(switchPeriodKind({ kind: 'range', from: '', to: '2026-04-02' })).toEqual({
      kind: 'month',
      month: '2026-04',
    })
  })
})

describe('summarizeHistoryPeriod', () => {
  const profile = {
    id: 'main',
    openingBalance: 1_000_000,
    openingBalanceDate: at(1, 5, 0),
    timezone: ZONE,
    currency: 'IDR',
    createdAt: at(1, 5, 0),
    updatedAt: at(1, 5, 0),
  } as const
  const lama = tx({
    name: 'Sebelum tanggal mulai',
    amount: 7_000,
    transactionDate: at(12, 20, 10, 2025),
  })
  const rows = [...all, lama]
  const summary = (period: HistoryPeriod) => summarizeHistoryPeriod(profile, rows, period)

  it('menjumlah pemasukan, pengeluaran, dan selisih; transaksi terhapus dan Saldo Awal tidak ikut', () => {
    expect(summary({ kind: 'month', month: '2026-01' })).toEqual({
      totalIncome: 5_000_000,
      totalExpense: 35_000,
      netCashFlow: 4_965_000,
      transactionCount: 3,
    })
  })

  it('selisih negatif bila pengeluaran lebih besar', () => {
    expect(summary({ kind: 'month', month: '2026-02' })).toMatchObject({
      totalIncome: 0,
      totalExpense: 30_000,
      netCashFlow: -30_000,
    })
  })

  it('rentang khusus', () => {
    expect(summary({ kind: 'range', from: '2026-01-12', to: '2026-01-12' })).toMatchObject({
      totalIncome: 5_000_000,
      totalExpense: 15_000,
      transactionCount: 2,
    })
  })

  it('transaksi sebelum tanggal mulai pencatatan tidak dihitung (aturan sama dengan saldo)', () => {
    expect(summary({ kind: 'month', month: '2025-12' })).toEqual({
      totalIncome: 0,
      totalExpense: 0,
      netCashFlow: 0,
      transactionCount: 0,
    })
  })

  it('periode tanpa transaksi: semuanya nol', () => {
    expect(summary({ kind: 'month', month: '2026-03' })).toEqual({
      totalIncome: 0,
      totalExpense: 0,
      netCashFlow: 0,
      transactionCount: 0,
    })
  })

  it('periode tidak valid: null', () => {
    expect(summary({ kind: 'range', from: '2026-01-12', to: '2026-01-10' })).toBeNull()
  })
})
