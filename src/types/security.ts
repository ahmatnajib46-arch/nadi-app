/** Id tetap untuk satu-satunya kredensial PIN. */
export const PIN_CREDENTIAL_ID = 'pin' as const

/**
 * Kredensial PIN. Hanya turunan PBKDF2 (hash) dan salt yang disimpan, tidak pernah PIN-nya.
 * Disimpan di tabel terpisah (bukan di pengaturan umum) sehingga dapat dikecualikan dari
 * backup (Blueprint 4.4). Penghitung gagal dan batas kunci ikut disimpan agar tetap berlaku
 * setelah aplikasi ditutup.
 */
export type PinCredential = {
  id: typeof PIN_CREDENTIAL_ID
  algorithm: 'PBKDF2-SHA256'
  iterations: number
  salt: Uint8Array<ArrayBuffer>
  hash: Uint8Array<ArrayBuffer>
  /** Percobaan gagal berturut-turut sejak PIN terakhir benar. */
  failedAttempts: number
  /** Selama waktu ini belum lewat, PIN tidak diperiksa sama sekali. */
  lockedUntil?: Date
  createdAt: Date
  updatedAt: Date
}
