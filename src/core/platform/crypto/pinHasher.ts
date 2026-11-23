/**
 * Adapter kriptografi untuk PIN (Tech Spec 10: gunakan Web Crypto API). Memakai PBKDF2-HMAC-
 * SHA-256, satu-satunya fungsi penurunan kunci berbasis kata sandi yang tersedia di Web Crypto;
 * tidak ada algoritma buatan sendiri.
 */
export type PinHasher = {
  randomSalt(): Uint8Array<ArrayBuffer>
  derive(pin: string, salt: Uint8Array, iterations: number): Promise<Uint8Array<ArrayBuffer>>
}

const SALT_BYTES = 16
const HASH_BITS = 256

export const webPinHasher: PinHasher = {
  randomSalt() {
    return crypto.getRandomValues(new Uint8Array(SALT_BYTES))
  },

  async derive(pin, salt, iterations) {
    if (!globalThis.crypto?.subtle) {
      // Konteks tidak aman (bukan HTTPS/localhost): tidak ada fallback, PIN tidak boleh dilemahkan.
      throw new Error('Web Crypto API tidak tersedia pada konteks ini.')
    }
    const key = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(pin),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', hash: 'SHA-256', salt: new Uint8Array(salt), iterations },
      key,
      HASH_BITS,
    )
    return new Uint8Array(bits)
  },
}

/**
 * Membandingkan dua deretan byte tanpa berhenti di byte pertama yang berbeda (tidak ada
 * percabangan terhadap isi). JavaScript TIDAK menjamin waktu konstan (JIT, mesin berbeda), jadi
 * ini hanya upaya terbaik. Risikonya kecil: yang dibandingkan adalah hasil PBKDF2 dari tebakan
 * penyerang, bukan PIN-nya, sehingga penyerang tidak dapat mengatur byte yang diuji.
 */
export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i]
  return diff === 0
}
