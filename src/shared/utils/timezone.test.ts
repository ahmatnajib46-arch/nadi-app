import { describe, expect, it } from 'vitest'

import { getDeviceTimeZone, normalizeTimeZone, startOfDayInTimeZone } from './timezone'

const iso = (value: string) => new Date(value)

describe('normalizeTimeZone', () => {
  it('menerima nama IANA dan menormalkan huruf besar-kecil', () => {
    expect(normalizeTimeZone('Asia/Jakarta')).toBe('Asia/Jakarta')
    expect(normalizeTimeZone('  asia/jakarta ')).toBe('Asia/Jakarta')
    expect(normalizeTimeZone('UTC')).toBe('UTC')
  })

  it.each([
    ['kosong', ''],
    ['spasi', '   '],
    ['bukan zona', 'Bukan/Zona'],
    ['offset positif', '+07:00'],
    ['offset negatif', '-05:00'],
    ['bukan string', 123],
    ['undefined', undefined],
  ])('menolak zona waktu %s', (_label, value) => {
    expect(() => normalizeTimeZone(value)).toThrow(RangeError)
  })

  it('zona waktu perangkat adalah nama IANA yang valid', () => {
    expect(() => normalizeTimeZone(getDeviceTimeZone())).not.toThrow()
  })
})

describe('startOfDayInTimeZone (hasil tidak bergantung pada zona waktu proses)', () => {
  it('Asia/Jakarta (UTC+7, tanpa DST)', () => {
    // 2026-01-10 20:00Z = 2026-01-11 03:00 WIB → awal hari 11 Jan WIB = 10 Jan 17:00Z
    expect(startOfDayInTimeZone(iso('2026-01-10T20:00:00Z'), 'Asia/Jakarta')).toEqual(
      iso('2026-01-10T17:00:00Z'),
    )
    // Tepat pada batas hari tetap menghasilkan batas itu sendiri.
    expect(startOfDayInTimeZone(iso('2026-01-10T17:00:00Z'), 'Asia/Jakarta')).toEqual(
      iso('2026-01-10T17:00:00Z'),
    )
    // Satu milidetik sebelum batas masuk hari sebelumnya.
    expect(startOfDayInTimeZone(iso('2026-01-10T16:59:59.999Z'), 'Asia/Jakarta')).toEqual(
      iso('2026-01-09T17:00:00Z'),
    )
  })

  it('America/New_York (UTC-5 musim dingin)', () => {
    // 2026-01-10 03:00Z = 2026-01-09 22:00 EST → awal hari 9 Jan EST = 9 Jan 05:00Z
    expect(startOfDayInTimeZone(iso('2026-01-10T03:00:00Z'), 'America/New_York')).toEqual(
      iso('2026-01-09T05:00:00Z'),
    )
  })

  it('menangani DST: hari transisi 8 Mar 2026 (EST) dan hari sesudahnya 9 Mar (EDT)', () => {
    expect(startOfDayInTimeZone(iso('2026-03-08T15:00:00Z'), 'America/New_York')).toEqual(
      iso('2026-03-08T05:00:00Z'),
    )
    expect(startOfDayInTimeZone(iso('2026-03-09T15:00:00Z'), 'America/New_York')).toEqual(
      iso('2026-03-09T04:00:00Z'),
    )
  })

  it('menangani zona yang melewatkan tengah malam saat DST (Havana, 8 Mar 2026)', () => {
    // Tengah malam lokal tidak ada: awal hari adalah instan pertama hari itu (01:00 CDT).
    const start = startOfDayInTimeZone(iso('2026-03-08T12:00:00Z'), 'America/Havana')

    expect(start).toEqual(iso('2026-03-08T05:00:00Z'))
    // Satu milidetik sebelumnya masih hari sebelumnya.
    expect(startOfDayInTimeZone(new Date(start.getTime() - 1), 'America/Havana')).toEqual(
      iso('2026-03-07T05:00:00Z'),
    )
  })

  it('menangani akhir DST: hari berdurasi 25 jam (1 Nov 2026, New York)', () => {
    expect(startOfDayInTimeZone(iso('2026-11-01T20:00:00Z'), 'America/New_York')).toEqual(
      iso('2026-11-01T04:00:00Z'),
    )
    expect(startOfDayInTimeZone(iso('2026-11-02T20:00:00Z'), 'America/New_York')).toEqual(
      iso('2026-11-02T05:00:00Z'),
    )
  })

  it('zona dengan offset setengah jam dan lewat garis tanggal', () => {
    // Asia/Kolkata UTC+5:30: 2026-01-10 19:00Z = 2026-01-11 00:30 IST → 10 Jan 18:30Z
    expect(startOfDayInTimeZone(iso('2026-01-10T19:00:00Z'), 'Asia/Kolkata')).toEqual(
      iso('2026-01-10T18:30:00Z'),
    )
    // Pacific/Kiritimati UTC+14: 2026-01-10 12:00Z = 2026-01-11 02:00 → 11 Jan 00:00 = 10 Jan 10:00Z
    expect(startOfDayInTimeZone(iso('2026-01-10T12:00:00Z'), 'Pacific/Kiritimati')).toEqual(
      iso('2026-01-10T10:00:00Z'),
    )
  })

  it('idempoten: awal hari dari awal hari adalah dirinya sendiri', () => {
    const zones = ['Asia/Jakarta', 'America/New_York', 'Europe/London', 'Australia/Lord_Howe']
    for (const zone of zones) {
      const once = startOfDayInTimeZone(iso('2026-06-15T13:37:00Z'), zone)
      expect(startOfDayInTimeZone(once, zone)).toEqual(once)
    }
  })
})
