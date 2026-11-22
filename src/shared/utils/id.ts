/**
 * Pembangkit ID UUID v4.
 *
 * `crypto.randomUUID()` hanya tersedia di konteks aman (HTTPS/localhost). Pada konteks
 * non-aman (mis. uji perangkat lewat `http://192.168.x.x`), UUID dibangun dari
 * `crypto.getRandomValues()`, yang tetap acak secara kriptografis. Jika tidak ada sumber
 * acak kriptografis sama sekali, fungsi melempar error — ID tidak pernah dibuat dari
 * `Math.random()`.
 */
type RandomSource = Pick<Crypto, 'getRandomValues'> & Partial<Pick<Crypto, 'randomUUID'>>

export function generateId(source: RandomSource | undefined = globalThis.crypto): string {
  if (typeof source?.randomUUID === 'function') {
    return source.randomUUID()
  }
  if (typeof source?.getRandomValues !== 'function') {
    throw new Error('Sumber angka acak kriptografis tidak tersedia untuk membuat ID.')
  }

  const bytes = source.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40 // versi 4
  bytes[8] = (bytes[8] & 0x3f) | 0x80 // varian RFC 4122

  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
