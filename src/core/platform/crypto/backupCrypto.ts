/**
 * Adapter Web Crypto untuk backup terenkripsi (Tech Spec 9.3). Hanya primitif tipis di atas
 * `crypto.subtle`; seluruh logika (format, AAD, urutan operasi) ada di `core/backup`.
 *
 * Tidak ada algoritma buatan sendiri dan tidak ada fallback di luar Web Crypto: bila API tidak
 * tersedia (konteks tidak aman), operasi gagal. Fungsi ini tidak mencatat apa pun ke log.
 */

/** Salinan berbasis ArrayBuffer: tipe yang diminta `crypto.subtle`, tanpa mengubah aslinya. */
const copy = (bytes: Uint8Array): Uint8Array<ArrayBuffer> => new Uint8Array(bytes)

/** Web Crypto tidak ada (konteks tidak aman/peramban lama): masalah lingkungan, bukan Recovery Key. */
export class WebCryptoUnavailableError extends Error {
  constructor() {
    super('Web Crypto API tidak tersedia pada konteks ini.')
    this.name = 'WebCryptoUnavailableError'
  }
}

function subtle(): SubtleCrypto {
  const api = globalThis.crypto?.subtle
  if (!api) throw new WebCryptoUnavailableError()
  return api
}

/** Byte acak dari CSPRNG peramban (`getRandomValues`), maksimal 256 byte per panggilan. */
export function randomBytes(length: number): Uint8Array<ArrayBuffer> {
  if (!Number.isInteger(length) || length < 1 || length > 256) {
    throw new RangeError('Panjang byte acak harus bilangan bulat 1 sampai 256.')
  }
  return crypto.getRandomValues(new Uint8Array(length))
}

export async function sha256(data: Uint8Array): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await subtle().digest('SHA-256', copy(data)))
}

/**
 * "Handle" HKDF dari Recovery Key: CryptoKey NON-EXTRACTABLE yang hanya dapat dipakai untuk
 * `deriveKey`. Spesifikasi Web Crypto mewajibkan kunci HKDF non-extractable.
 */
export async function importHkdfHandle(keyBytes: Uint8Array): Promise<CryptoKey> {
  return subtle().importKey('raw', copy(keyBytes), 'HKDF', false, ['deriveKey'])
}

/** KEK AES-256-GCM non-extractable, hanya untuk `wrapKey` dan `unwrapKey`. */
export async function deriveKek(
  handle: CryptoKey,
  salt: Uint8Array,
  info: Uint8Array,
): Promise<CryptoKey> {
  return subtle().deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: copy(salt), info: copy(info) },
    handle,
    { name: 'AES-GCM', length: 256 },
    false,
    ['wrapKey', 'unwrapKey'],
  )
}

/**
 * DEK baru. EXTRACTABLE hanya karena `wrapKey` mensyaratkannya (kunci yang dibungkus harus
 * extractable); usage `encrypt` saja. Aplikasi tidak pernah memanggil `exportKey` atasnya.
 */
export async function generateDek(): Promise<CryptoKey> {
  return subtle().generateKey({ name: 'AES-GCM', length: 256 }, true, ['encrypt'])
}

export async function wrapDek(
  dek: CryptoKey,
  kek: CryptoKey,
  iv: Uint8Array,
  aad: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const wrapped = await subtle().wrapKey('raw', dek, kek, {
    name: 'AES-GCM',
    iv: copy(iv),
    additionalData: copy(aad),
    tagLength: 128,
  })
  return new Uint8Array(wrapped)
}

/** DEK hasil unwrap: NON-EXTRACTABLE, usage `decrypt` saja. */
export async function unwrapDek(
  wrapped: Uint8Array,
  kek: CryptoKey,
  iv: Uint8Array,
  aad: Uint8Array,
): Promise<CryptoKey> {
  return subtle().unwrapKey(
    'raw',
    copy(wrapped),
    kek,
    { name: 'AES-GCM', iv: copy(iv), additionalData: copy(aad), tagLength: 128 },
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt'],
  )
}

export async function encryptPayload(
  dek: CryptoKey,
  iv: Uint8Array,
  aad: Uint8Array,
  plaintext: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const ciphertext = await subtle().encrypt(
    { name: 'AES-GCM', iv: copy(iv), additionalData: copy(aad), tagLength: 128 },
    dek,
    copy(plaintext),
  )
  return new Uint8Array(ciphertext)
}

export async function decryptPayload(
  dek: CryptoKey,
  iv: Uint8Array,
  aad: Uint8Array,
  ciphertext: Uint8Array,
): Promise<Uint8Array<ArrayBuffer>> {
  const plaintext = await subtle().decrypt(
    { name: 'AES-GCM', iv: copy(iv), additionalData: copy(aad), tagLength: 128 },
    dek,
    copy(ciphertext),
  )
  return new Uint8Array(plaintext)
}
