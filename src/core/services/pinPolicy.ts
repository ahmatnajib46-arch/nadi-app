/**
 * Kebijakan PIN lemah (keputusan produk). PIN ditolak bila:
 * - semua digit sama (000000, 111111, ...);
 * - berurutan naik atau turun satu angka tanpa melompat (012345, 123456, 456789, 987654,
 *   654321, 543210); urutan yang memutar lewat 9→0 (mis. 567890) tidak termasuk;
 * - pola 2 digit diulang (121212) atau pola 3 digit diulang (123123, 112112).
 * Ini bukan jaminan PIN kuat: ruang PIN 6 digit tetap kecil (lihat catatan di securityService).
 */
export function isWeakPin(pin: string): boolean {
  if (/^(\d)\1{5}$/.test(pin)) return true
  if (/^(\d{2})\1{2}$/.test(pin) || /^(\d{3})\1$/.test(pin)) return true

  const steps = [...pin].slice(1).map((digit, index) => Number(digit) - Number(pin[index]))
  return steps.every((step) => step === 1) || steps.every((step) => step === -1)
}

export const WEAK_PIN_MESSAGE =
  'PIN terlalu mudah ditebak (mis. 000000, 123456, 654321, atau pola berulang seperti 121212). Pilih kombinasi lain.'
