import type { PinResult } from '../state/securityContext'

/** Pesan untuk hasil PIN yang gagal; teks hitung mundur ditambahkan oleh pemanggil. */
export function describePinFailure(result: Exclude<PinResult, { ok: true }>): string {
  if (result.reason === 'wrong') {
    return `PIN salah. Sisa ${result.attemptsLeft} percobaan sebelum dikunci sementara.`
  }
  if (result.reason === 'locked') return 'Terlalu banyak percobaan gagal.'
  return result.message
}
