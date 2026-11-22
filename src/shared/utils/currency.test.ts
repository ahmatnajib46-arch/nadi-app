import { describe, expect, it } from 'vitest'

import { extractAmountDigits, formatRupiah, formatThousands, MAX_AMOUNT_DIGITS } from './currency'

describe('formatRupiah', () => {
  it('memakai format PRD: Rp1.000.000 tanpa spasi dan tanpa desimal', () => {
    expect(formatRupiah(0)).toBe('Rp0')
    expect(formatRupiah(25_000)).toBe('Rp25.000')
    expect(formatRupiah(1_000_000)).toBe('Rp1.000.000')
    expect(formatRupiah(5_750_000)).toBe('Rp5.750.000')
  })

  it('menulis tanda minus di depan Rp untuk nilai negatif', () => {
    expect(formatRupiah(-75_000)).toBe('-Rp75.000')
  })
})

describe('input nominal', () => {
  it('extractAmountDigits hanya mengambil digit dan membuang nol di depan', () => {
    expect(extractAmountDigits('Rp 1.500.000')).toBe('1500000')
    expect(extractAmountDigits('abc')).toBe('')
    expect(extractAmountDigits('0025')).toBe('25')
    expect(extractAmountDigits('0')).toBe('0')
    expect(extractAmountDigits('12,5')).toBe('125')
  })

  it('membatasi panjang agar tetap di bawah batas safe integer', () => {
    const digits = extractAmountDigits('9'.repeat(40))

    expect(digits).toHaveLength(MAX_AMOUNT_DIGITS)
    expect(Number.isSafeInteger(Number(digits))).toBe(true)
  })

  it('formatThousands memberi pemisah ribuan atau kosong', () => {
    expect(formatThousands('1500000')).toBe('1.500.000')
    expect(formatThousands('')).toBe('')
  })
})
