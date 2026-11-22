import { describe, expect, it } from 'vitest'

import {
  getCalendarDate,
  getDeviceTimeZone,
  getMonthRangeInTimeZone,
  normalizeTimeZone,
  parseDateInputValue,
  parseTimeInputValue,
  startOfDayInTimeZone,
  toDateInputValue,
  toTimeInputValue,
  zonedTimeToInstant,
} from './timezone'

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

describe('getMonthRangeInTimeZone', () => {
  it('Asia/Jakarta: awal Januari 2026 WIB sampai awal Februari 2026 WIB', () => {
    const range = getMonthRangeInTimeZone(iso('2026-01-15T05:00:00Z'), 'Asia/Jakarta')

    expect(range.start).toEqual(iso('2025-12-31T17:00:00Z'))
    expect(range.end).toEqual(iso('2026-01-31T17:00:00Z'))
  })

  it('batas bulan mengikuti zona waktu, bukan UTC', () => {
    // 2026-01-31 20:00Z sudah 1 Feb 03:00 WIB → bulan Februari menurut WIB.
    const range = getMonthRangeInTimeZone(iso('2026-01-31T20:00:00Z'), 'Asia/Jakarta')

    expect(range.start).toEqual(iso('2026-01-31T17:00:00Z'))
    expect(range.end).toEqual(iso('2026-02-28T17:00:00Z'))
  })

  it('menangani DST dan pergantian tahun (New York, Desember 2026)', () => {
    const range = getMonthRangeInTimeZone(iso('2026-12-20T12:00:00Z'), 'America/New_York')

    expect(range.start).toEqual(iso('2026-12-01T05:00:00Z'))
    expect(range.end).toEqual(iso('2027-01-01T05:00:00Z'))
    // Maret 2026: awal bulan EST (UTC-5), awal April EDT (UTC-4).
    const march = getMonthRangeInTimeZone(iso('2026-03-20T12:00:00Z'), 'America/New_York')
    expect(march.start).toEqual(iso('2026-03-01T05:00:00Z'))
    expect(march.end).toEqual(iso('2026-04-01T04:00:00Z'))
  })

  it('instan tepat pada batas termasuk bulan barunya', () => {
    const range = getMonthRangeInTimeZone(iso('2026-01-31T17:00:00Z'), 'Asia/Jakarta')

    expect(range.start).toEqual(iso('2026-01-31T17:00:00Z'))
  })
})

describe('tanggal dan waktu input', () => {
  it('toDateInputValue dan getCalendarDate memakai zona yang diberikan', () => {
    expect(toDateInputValue(iso('2026-01-10T20:00:00Z'), 'Asia/Jakarta')).toBe('2026-01-11')
    expect(toDateInputValue(iso('2026-01-10T20:00:00Z'), 'America/New_York')).toBe('2026-01-10')
    expect(getCalendarDate(iso('2026-01-10T20:00:00Z'), 'Asia/Jakarta')).toEqual({
      year: 2026,
      month: 1,
      day: 11,
    })
  })

  it('toTimeInputValue memberi HH:mm 24 jam, termasuk tengah malam', () => {
    expect(toTimeInputValue(iso('2026-01-10T20:05:00Z'), 'Asia/Jakarta')).toBe('03:05')
    expect(toTimeInputValue(iso('2026-01-10T17:00:00Z'), 'Asia/Jakarta')).toBe('00:00')
  })

  it.each([
    ['2026-02-28', { year: 2026, month: 2, day: 28 }],
    ['2028-02-29', { year: 2028, month: 2, day: 29 }],
  ])('parseDateInputValue menerima %s', (value, expected) => {
    expect(parseDateInputValue(value)).toEqual(expected)
  })

  it.each(['', '2026-02-30', '2026-13-01', '2026-1-1', 'abcd-ef-gh', '2027-02-29'])(
    'parseDateInputValue menolak "%s"',
    (value) => {
      expect(parseDateInputValue(value)).toBeNull()
    },
  )

  it('parseTimeInputValue', () => {
    expect(parseTimeInputValue('09:30')).toEqual({ hour: 9, minute: 30 })
    expect(parseTimeInputValue('24:00')).toBeNull()
    expect(parseTimeInputValue('9:30')).toBeNull()
    expect(parseTimeInputValue('')).toBeNull()
  })

  it('zonedTimeToInstant: waktu dinding pada zona tertentu menjadi instan yang benar', () => {
    const day = { year: 2026, month: 1, day: 11 }
    expect(zonedTimeToInstant(day, 9, 30, 'Asia/Jakarta')).toEqual(iso('2026-01-11T02:30:00Z'))
    // New York: sebelum dan sesudah DST dimulai (8 Mar 2026, 02:00 → 03:00).
    expect(zonedTimeToInstant({ year: 2026, month: 3, day: 8 }, 1, 30, 'America/New_York')).toEqual(
      iso('2026-03-08T06:30:00Z'),
    )
    expect(zonedTimeToInstant({ year: 2026, month: 3, day: 8 }, 12, 0, 'America/New_York')).toEqual(
      iso('2026-03-08T16:00:00Z'),
    )
    expect(
      zonedTimeToInstant({ year: 2026, month: 11, day: 1 }, 12, 0, 'America/New_York'),
    ).toEqual(iso('2026-11-01T17:00:00Z'))
  })

  it('zonedTimeToInstant adalah kebalikan dari toDateInputValue/toTimeInputValue', () => {
    for (const zone of ['Asia/Jakarta', 'America/New_York', 'Pacific/Auckland', 'Asia/Kolkata']) {
      const instant = zonedTimeToInstant({ year: 2026, month: 6, day: 15 }, 13, 37, zone)

      expect(toDateInputValue(instant, zone)).toBe('2026-06-15')
      expect(toTimeInputValue(instant, zone)).toBe('13:37')
    }
  })
})
