import { describe, expect, it } from 'vitest'

import type { AuditLog, Category } from '@/types/finance'

import { describeTransactionHistory } from './transactionHistory'

const zone = 'Asia/Jakarta'
const created = new Date('2026-01-10T02:00:00Z')
const tx = { id: 'tx-1', createdAt: created }

const category = (id: string, name: string): Category => ({
  id,
  name,
  type: 'expense',
  icon: 'x',
  isDefault: true,
  isActive: true,
  createdAt: created,
  updatedAt: created,
})
const categories = [category('c-food', 'Makanan'), category('c-fun', 'Hiburan')]

let seq = 0
const log = (overrides: Partial<AuditLog>): AuditLog => ({
  id: `log-${++seq}`,
  entityType: 'transaction',
  entityId: tx.id,
  action: 'transaction_updated',
  createdAt: new Date('2026-01-11T02:00:00Z'),
  ...overrides,
})

describe('describeTransactionHistory', () => {
  it('selalu dimulai dengan entri "Dicatat" dari createdAt, juga tanpa log', () => {
    const entries = describeTransactionHistory(tx, [], categories, zone)

    expect(entries).toEqual([{ id: 'created-tx-1', at: created, title: 'Dicatat', changes: [] }])
  })

  it('memformat perubahan nominal, nama, jenis, kategori, tanggal, dan catatan', () => {
    const entries = describeTransactionHistory(
      tx,
      [
        log({
          before: {
            name: 'Kopi',
            amount: 25_000,
            type: 'expense',
            categoryId: 'c-food',
            transactionDate: new Date('2026-01-10T02:00:00Z'),
          },
          after: {
            name: 'Kopi susu',
            amount: 30_000,
            type: 'income',
            categoryId: 'c-fun',
            transactionDate: new Date('2026-01-12T03:30:00Z'),
          },
        }),
      ],
      categories,
      zone,
    )

    expect(entries[1].title).toBe('Diubah')
    expect(entries[1].changes).toEqual([
      'Nama: Kopi → Kopi susu',
      'Nominal: Rp25.000 → Rp30.000',
      'Jenis: Pengeluaran → Pemasukan',
      'Kategori: Makanan → Hiburan',
      expect.stringMatching(/^Tanggal: .+ 2026, 09[.:]00 → .+ 2026, 10[.:]30$/),
    ])
  })

  it('catatan ditambahkan atau dihapus ditampilkan dengan tanda kosong', () => {
    const entries = describeTransactionHistory(
      tx,
      [
        log({ after: { notes: 'baru' }, createdAt: new Date('2026-01-11T02:00:00Z') }),
        log({
          before: { notes: 'baru' },
          after: { notes: null },
          createdAt: new Date('2026-01-12T02:00:00Z'),
        }),
      ],
      categories,
      zone,
    )

    expect(entries[1].changes).toEqual(['Catatan: — → baru'])
    expect(entries[2].changes).toEqual(['Catatan: baru → —'])
  })

  it('menampilkan hapus dan pulihkan sebagai kejadian tanpa rincian', () => {
    const entries = describeTransactionHistory(
      tx,
      [
        log({ action: 'transaction_deleted', after: { deletedAt: new Date() } }),
        log({
          action: 'transaction_restored',
          after: { deletedAt: null },
          createdAt: new Date('2026-01-12T02:00:00Z'),
        }),
      ],
      categories,
      zone,
    )

    expect(entries.map((entry) => entry.title)).toEqual([
      'Dicatat',
      'Dipindahkan ke Sampah',
      'Dipulihkan dari Sampah',
    ])
    expect(entries.slice(1).every((entry) => entry.changes.length === 0)).toBe(true)
  })

  it('mengurutkan dari yang terlama walau log datang tak berurutan', () => {
    const entries = describeTransactionHistory(
      tx,
      [
        log({ action: 'transaction_restored', createdAt: new Date('2026-01-15T00:00:00Z') }),
        log({ action: 'transaction_deleted', createdAt: new Date('2026-01-13T00:00:00Z') }),
      ],
      categories,
      zone,
    )

    expect(entries.map((entry) => entry.title)).toEqual([
      'Dicatat',
      'Dipindahkan ke Sampah',
      'Dipulihkan dari Sampah',
    ])
  })

  it('kategori yang tidak dikenal tidak membuat error dan field asing diabaikan', () => {
    const entries = describeTransactionHistory(
      tx,
      [log({ before: { categoryId: 'hilang' }, after: { categoryId: 'c-food', rahasia: 'x' } })],
      categories,
      zone,
    )

    expect(entries[1].changes).toEqual(['Kategori: Kategori tidak dikenal → Makanan'])
  })

  it('aksi audit milik entitas lain (mis. saldo awal) diabaikan', () => {
    const entries = describeTransactionHistory(
      tx,
      [log({ action: 'opening_balance_changed' })],
      categories,
      zone,
    )

    expect(entries).toHaveLength(1)
  })
})
