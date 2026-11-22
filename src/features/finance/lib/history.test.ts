import { describe, expect, it } from 'vitest'

import { zonedTimeToInstant } from '@/shared/utils/timezone'
import type { FinancialProfile, Transaction } from '@/types/finance'

import { buildHistoryGroups } from './history'

const zone = 'Asia/Jakarta'
const at = (day: number, hour: number, minute = 0, month = 1) =>
  zonedTimeToInstant({ year: 2026, month, day }, hour, minute, zone)

const profile: FinancialProfile = {
  id: 'main',
  openingBalance: 1_000_000,
  openingBalanceDate: at(5, 0),
  timezone: zone,
  currency: 'IDR',
  createdAt: at(5, 0),
  updatedAt: at(5, 0),
}

const tx = (
  id: string,
  transactionDate: Date,
  overrides: Partial<Transaction> = {},
): Transaction => ({
  id,
  name: id,
  amount: 1000,
  type: 'expense',
  categoryId: 'c',
  transactionDate,
  source: 'manual',
  createdAt: transactionDate,
  updatedAt: transactionDate,
  ...overrides,
})

describe('buildHistoryGroups', () => {
  it('mengelompokkan per tanggal pada zona waktu profil, tanggal terbaru di atas', () => {
    const groups = buildHistoryGroups(
      [tx('a', at(10, 9)), tx('b', at(12, 9)), tx('c', at(12, 18)), tx('d', at(8, 23, 59))],
      profile,
    )

    expect(groups.map((group) => group.key)).toEqual([
      '2026-01-12',
      '2026-01-10',
      '2026-01-08',
      '2026-01-05',
    ])
  })

  it('dalam satu hari, waktu terbaru di atas, dan menghitung jumlah transaksi', () => {
    const [first] = buildHistoryGroups(
      [tx('pagi', at(12, 9)), tx('malam', at(12, 18)), tx('siang', at(12, 13))],
      profile,
    )

    const ids = first.items.flatMap((item) =>
      item.kind === 'transaction' ? [item.transaction.id] : [],
    )
    expect(ids).toEqual(['malam', 'siang', 'pagi'])
    expect(first.transactionCount).toBe(3)
  })

  it('batas hari mengikuti zona waktu profil, bukan UTC', () => {
    // 2026-01-11 16:30Z = 2026-01-11 23:30 WIB; 17:00Z = 2026-01-12 00:00 WIB.
    const groups = buildHistoryGroups(
      [
        tx('akhir-11', new Date('2026-01-11T16:59:59Z')),
        tx('awal-12', new Date('2026-01-11T17:00:00Z')),
      ],
      profile,
    )

    expect(groups.map((group) => group.key)).toEqual(['2026-01-12', '2026-01-11', '2026-01-05'])
  })

  it('menyertakan Saldo Awal sebagai entri khusus pada tanggal mulai, bukan transaksi', () => {
    const groups = buildHistoryGroups([tx('a', at(10, 9))], profile)
    const last = groups[groups.length - 1]

    expect(last.key).toBe('2026-01-05')
    expect(last.transactionCount).toBe(0)
    expect(last.items).toEqual([
      { kind: 'opening', amount: 1_000_000, date: profile.openingBalanceDate },
    ])
  })

  it('pada tanggal mulai yang sama, Saldo Awal berada paling bawah pada hari itu', () => {
    const groups = buildHistoryGroups([tx('a', at(5, 9)), tx('b', at(5, 15))], profile)
    const group = groups[0]

    expect(group.key).toBe('2026-01-05')
    expect(group.items.map((item) => item.kind)).toEqual(['transaction', 'transaction', 'opening'])
    expect(group.transactionCount).toBe(2)
  })

  it('tanpa transaksi hanya ada satu grup berisi Saldo Awal', () => {
    const groups = buildHistoryGroups([], profile)

    expect(groups).toHaveLength(1)
    expect(groups[0].items[0].kind).toBe('opening')
  })

  it('menandai transaksi sebelum tanggal mulai sebagai tidak dihitung', () => {
    const groups = buildHistoryGroups([tx('lama', at(2, 9)), tx('baru', at(6, 9))], profile)
    const flags = groups.flatMap((group) =>
      group.items.flatMap((item) =>
        item.kind === 'transaction' ? [[item.transaction.id, item.counted]] : [],
      ),
    )

    expect(Object.fromEntries(flags)).toEqual({ lama: false, baru: true })
  })

  it('tidak mengubah array masukan', () => {
    const input = [tx('a', at(10, 9)), tx('b', at(12, 9))]
    const snapshot = input.map((item) => item.id)

    buildHistoryGroups(input, profile)

    expect(input.map((item) => item.id)).toEqual(snapshot)
  })
})
