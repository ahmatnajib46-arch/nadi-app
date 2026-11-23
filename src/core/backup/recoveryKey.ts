import { importHkdfHandle, randomBytes, sha256 } from '@/core/platform/crypto/backupCrypto'

import { generateKid, isKid } from './envelope'

/**
 * Recovery Key (Tech Spec 9.3). Biner: versi (1) + kunci (32) + checksum (2) = 35 byte =
 * 280 bit, ditulis sebagai Crockford base32 sepanjang 56 karakter (tanpa bit sisa), tampil
 * 14 kelompok × 4 karakter dipisah "-".
 *
 * Checksum = 2 byte pertama SHA-256("NADI-RK" || versi || kunci). Ia hanya mendeteksi salah
 * ketik (peluang lolos acak 1/65.536); kebenaran kunci dibuktikan oleh tag AES-GCM saat
 * dekripsi. Modul ini tidak pernah mencatat, menyimpan, atau mengembalikan kunci ke storage.
 */
export const RECOVERY_KEY_VERSION = 1
export const RECOVERY_KEY_BYTES = 32
export const RECOVERY_KEY_TEXT_LENGTH = 56

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const CHECKSUM_BYTES = 2
const CHECKSUM_LABEL = new TextEncoder().encode('NADI-RK')
const MAX_RAW_INPUT_LENGTH = 256

export type RecoveryKeyParseError = 'length' | 'charset' | 'version' | 'checksum'
export type ParsedRecoveryKey =
  { ok: true; key: Uint8Array<ArrayBuffer> } | { ok: false; error: RecoveryKeyParseError }

/** 32 byte acak dari CSPRNG. Pemanggil bertanggung jawab atas umur byte ini. */
export function generateRecoveryKeyBytes(): Uint8Array<ArrayBuffer> {
  return randomBytes(RECOVERY_KEY_BYTES)
}

async function checksum(version: number, key: Uint8Array): Promise<Uint8Array> {
  const input = new Uint8Array(CHECKSUM_LABEL.length + 1 + key.length)
  input.set(CHECKSUM_LABEL, 0)
  input[CHECKSUM_LABEL.length] = version
  input.set(key, CHECKSUM_LABEL.length + 1)
  const digest = await sha256(input)
  input.fill(0)
  return digest.slice(0, CHECKSUM_BYTES)
}

function encodeBase32(bytes: Uint8Array): string {
  let out = ''
  let buffer = 0
  let bits = 0
  for (const byte of bytes) {
    buffer = (buffer << 8) | byte
    bits += 8
    while (bits >= 5) {
      out += ALPHABET[(buffer >>> (bits - 5)) & 31]
      bits -= 5
    }
    buffer &= (1 << bits) - 1
  }
  if (bits > 0) out += ALPHABET[(buffer << (5 - bits)) & 31]
  return out
}

/** `null` bila ada karakter di luar alfabet. Panjang teks harus kelipatan yang pas dengan byte. */
function decodeBase32(text: string): Uint8Array<ArrayBuffer> | null {
  const out = new Uint8Array(Math.floor((text.length * 5) / 8))
  let buffer = 0
  let bits = 0
  let index = 0
  for (const char of text) {
    const value = ALPHABET.indexOf(char)
    if (value < 0) return null
    buffer = (buffer << 5) | value
    bits += 5
    if (bits >= 8) {
      out[index] = (buffer >>> (bits - 8)) & 255
      index += 1
      bits -= 8
    }
    buffer &= (1 << bits) - 1
  }
  return out
}

/**
 * Huruf besar; spasi dan "-" dibuang; O→0 dan I/L→1 (aturan Crockford). Pemetaan huruf besar
 * HANYA untuk a-z ASCII: `toUpperCase()` Unicode memetakan ı→I (lalu 1), ſ→S, dan ß→SS sehingga
 * karakter asing lolos sebagai karakter sah atau mengubah panjang.
 */
export function normalizeRecoveryKeyInput(input: string): string {
  return input
    .replace(/[\s-]/g, '')
    .replace(/[a-z]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 32))
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
}

/** Teks Recovery Key untuk ditampilkan satu kali: 14 kelompok × 4 karakter. */
export async function formatRecoveryKey(key: Uint8Array): Promise<string> {
  if (key.length !== RECOVERY_KEY_BYTES) throw new RangeError('Recovery Key harus 32 byte.')
  const body = new Uint8Array(1 + RECOVERY_KEY_BYTES + CHECKSUM_BYTES)
  body[0] = RECOVERY_KEY_VERSION
  body.set(key, 1)
  body.set(await checksum(RECOVERY_KEY_VERSION, key), 1 + RECOVERY_KEY_BYTES)
  const text = encodeBase32(body)
  body.fill(0)
  return text.match(/.{4}/g)!.join('-')
}

/**
 * Memvalidasi masukan pengguna berurutan: panjang → karakter → versi → checksum. Kesalahan
 * ketik dikembalikan sebagai hasil (bukan exception) agar UI dapat memberi tahu penyebabnya.
 */
export async function parseRecoveryKey(input: string): Promise<ParsedRecoveryKey> {
  if (typeof input !== 'string' || input.length > MAX_RAW_INPUT_LENGTH) {
    return { ok: false, error: 'length' }
  }
  const text = normalizeRecoveryKeyInput(input)
  // Panjang dihitung per karakter (code point), bukan unit UTF-16: emoji adalah satu karakter.
  if ([...text].length !== RECOVERY_KEY_TEXT_LENGTH) return { ok: false, error: 'length' }

  const body = decodeBase32(text)
  if (!body) return { ok: false, error: 'charset' }
  if (body[0] !== RECOVERY_KEY_VERSION) return { ok: false, error: 'version' }

  const key = body.slice(1, 1 + RECOVERY_KEY_BYTES)
  const expected = await checksum(body[0], key)
  const actual = body.slice(1 + RECOVERY_KEY_BYTES)
  body.fill(0)
  if (expected[0] !== actual[0] || expected[1] !== actual[1]) {
    key.fill(0)
    return { ok: false, error: 'checksum' }
  }
  return { ok: true, key }
}

/**
 * Handle HKDF non-extractable dari Recovery Key. Satu-satunya bentuk kunci yang boleh
 * bertahan; byte mentah dilepas oleh pemanggil (`fill(0)` hanya upaya terbaik, bukan jaminan
 * penghapusan memori).
 */
export async function createRecoveryKeyHandle(key: Uint8Array): Promise<CryptoKey> {
  if (key.length !== RECOVERY_KEY_BYTES) throw new RangeError('Recovery Key harus 32 byte.')
  return importHkdfHandle(key)
}

/**
 * Handle dan `kid` sebagai satu nilai beku: keduanya selalu milik Recovery Key yang sama, jadi
 * pemanggil (T2, rotasi) tidak dapat memasangkan handle kunci A dengan `kid` kunci B.
 */
export type BackupKey = Readonly<{ handle: CryptoKey; kid: string }>

export async function createBackupKey(
  key: Uint8Array,
  kid: string = generateKid(),
): Promise<BackupKey> {
  if (!isKid(kid)) throw new TypeError('kid tidak valid.')
  return Object.freeze({ handle: await createRecoveryKeyHandle(key), kid })
}
