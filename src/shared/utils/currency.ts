const numberFormatter = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 0 })

/** Format rupiah sesuai PRD 9.3: `Rp1.000.000` (negatif: `-Rp1.000.000`). */
export function formatRupiah(amount: number): string {
  const formatted = `Rp${numberFormatter.format(Math.abs(amount))}`
  return amount < 0 ? `-${formatted}` : formatted
}

/** Format angka dengan pemisah ribuan tanpa awalan (untuk kolom input). */
export function formatThousands(digits: string): string {
  return digits === '' ? '' : numberFormatter.format(Number(digits))
}

/** Maksimum digit pada kolom nominal (di bawah batas safe integer, 9.007.199.254.740.991). */
export const MAX_AMOUNT_DIGITS = 15

/** Mengambil hanya digit dari teks input dan membatasi panjangnya. */
export function extractAmountDigits(text: string): string {
  return text
    .replace(/\D/g, '')
    .replace(/^0+(?=\d)/, '')
    .slice(0, MAX_AMOUNT_DIGITS)
}
