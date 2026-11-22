import { describe, expect, it } from 'vitest'

import { formatLongDate, formatMonthYear, formatShortDate, formatTime } from './dateFormat'

const instant = new Date('2026-01-12T02:30:00Z') // 09:30 WIB, Senin

describe('dateFormat (zona waktu eksplisit)', () => {
  it('format tanggal panjang bahasa Indonesia', () => {
    expect(formatLongDate(instant, 'Asia/Jakarta')).toBe('Senin, 12 Januari 2026')
  })

  it('format tanggal pendek dan bulan', () => {
    expect(formatShortDate(instant, 'Asia/Jakarta')).toBe('12 Jan 2026')
    expect(formatMonthYear(instant, 'Asia/Jakarta')).toBe('Januari 2026')
  })

  it('jam 24 jam mengikuti zona waktu', () => {
    expect(formatTime(instant, 'Asia/Jakarta')).toBe('09:30')
    expect(formatTime(instant, 'America/New_York')).toBe('21:30')
  })

  it('tanggal mengikuti zona waktu (bukan zona proses)', () => {
    const lateUtc = new Date('2026-01-12T20:00:00Z')

    expect(formatShortDate(lateUtc, 'Asia/Jakarta')).toBe('13 Jan 2026')
    expect(formatShortDate(lateUtc, 'America/New_York')).toBe('12 Jan 2026')
  })
})
