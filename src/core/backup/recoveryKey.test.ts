import { describe, expect, it } from 'vitest'

import { sha256 } from '@/core/platform/crypto/backupCrypto'
import { testKeyBytes } from '@/test/backupFixtures'

import {
  createBackupKey,
  createRecoveryKeyHandle,
  formatRecoveryKey,
  generateRecoveryKeyBytes,
  normalizeRecoveryKeyInput,
  parseRecoveryKey,
  RECOVERY_KEY_BYTES,
  RECOVERY_KEY_TEXT_LENGTH,
} from './recoveryKey'

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'
const TEXT_SHAPE = /^(?:[0-9A-HJKMNP-TV-Z]{4}-){13}[0-9A-HJKMNP-TV-Z]{4}$/
/** Vektor uji untuk `testKeyBytes()`, dihitung secara independen (BigInt + SHA-256 Node). */
const KNOWN_TEXT = '045K-0NBT-KZ2E-J3HK-B1YT-5HZC-24V5-Q055-SBQH-8EAY-GEMC-VWGQ-7HGR-DKRK'

/** Pembaca base32 independen (BigInt) untuk memeriksa isi biner teks. */
function decodeIndependent(text: string): Uint8Array {
  let n = 0n
  for (const char of text.replace(/-/g, '')) n = (n << 5n) | BigInt(ALPHABET.indexOf(char))
  return Uint8Array.from({ length: 35 }, (_, i) => Number((n >> BigInt((34 - i) * 8)) & 255n))
}

/** Teks Recovery Key dengan versi dan checksum yang dihitung ulang di tes (bukan dari kode produksi). */
async function craft(version: number, key: Uint8Array): Promise<string> {
  const label = new TextEncoder().encode('NADI-RK')
  const digest = await sha256(Uint8Array.from([...label, version, ...key]))
  const body = Uint8Array.from([version, ...key, digest[0], digest[1]])
  let n = 0n
  for (const b of body) n = (n << 8n) | BigInt(b)
  let out = ''
  for (let i = 55; i >= 0; i -= 1) out += ALPHABET[Number((n >> BigInt(i * 5)) & 31n)]
  return out.match(/.{4}/g)!.join('-')
}

describe('generateRecoveryKeyBytes', () => {
  it('menghasilkan 32 byte acak yang berbeda setiap kali', () => {
    const a = generateRecoveryKeyBytes()
    const b = generateRecoveryKeyBytes()

    expect(a).toHaveLength(RECOVERY_KEY_BYTES)
    expect(a.some((byte) => byte !== 0)).toBe(true)
    expect([...a]).not.toEqual([...b])
  })
})

describe('formatRecoveryKey', () => {
  it('mencocokkan vektor uji independen dan struktur biner versi + kunci + checksum', async () => {
    const text = await formatRecoveryKey(testKeyBytes())

    expect(text).toBe(KNOWN_TEXT)
    const body = decodeIndependent(text)
    expect(body[0]).toBe(1)
    expect([...body.slice(1, 33)]).toEqual([...testKeyBytes()])
    const digest = await sha256(
      Uint8Array.from([...new TextEncoder().encode('NADI-RK'), 1, ...testKeyBytes()]),
    )
    expect([...body.slice(33)]).toEqual([digest[0], digest[1]])
  })

  it('selalu 56 karakter dalam 14 kelompok × 4 dari alfabet Crockford (tanpa I, L, O, U)', async () => {
    for (let i = 0; i < 20; i += 1) {
      const text = await formatRecoveryKey(generateRecoveryKeyBytes())

      expect(text).toMatch(TEXT_SHAPE)
      expect(text.replace(/-/g, '')).toHaveLength(RECOVERY_KEY_TEXT_LENGTH)
    }
  })

  it('menolak kunci yang bukan 32 byte', async () => {
    await expect(formatRecoveryKey(new Uint8Array(31))).rejects.toThrow(RangeError)
    await expect(formatRecoveryKey(new Uint8Array(33))).rejects.toThrow(RangeError)
  })
})

describe('parseRecoveryKey', () => {
  it('round-trip pada kunci acak', async () => {
    for (let i = 0; i < 10; i += 1) {
      const key = generateRecoveryKeyBytes()

      const parsed = await parseRecoveryKey(await formatRecoveryKey(key))

      expect(parsed).toMatchObject({ ok: true })
      expect(parsed.ok && [...parsed.key]).toEqual([...key])
    }
  })

  it('menormalkan huruf kecil, spasi, tanpa tanda hubung, dan pemisah campuran', async () => {
    const compact = KNOWN_TEXT.replace(/-/g, '')
    const variants = [
      KNOWN_TEXT.toLowerCase(),
      compact,
      compact.toLowerCase(),
      KNOWN_TEXT.replace(/-/g, ' '),
      `  ${KNOWN_TEXT.replace(/-/g, ' - ')}\n`,
      KNOWN_TEXT.replace(/-/g, '\t'),
    ]

    for (const input of variants) {
      const parsed = await parseRecoveryKey(input)
      expect(parsed.ok && [...parsed.key]).toEqual([...testKeyBytes()])
    }
  })

  it('menerapkan aturan Crockford: O→0 dan I/L→1', async () => {
    expect(normalizeRecoveryKeyInput('oO iI lL-ab cd')).toBe('001111ABCD')
    const confusable = KNOWN_TEXT.replace(/0/g, 'o').replace(/1/g, 'l')

    const parsed = await parseRecoveryKey(confusable)

    expect(parsed.ok && [...parsed.key]).toEqual([...testKeyBytes()])
  })

  it('error "length": terlalu pendek, terlalu panjang, kosong, bukan string, dan masukan raksasa', async () => {
    const inputs = [
      '',
      KNOWN_TEXT.slice(0, -1),
      `${KNOWN_TEXT}A`,
      'abc',
      'A'.repeat(1000),
      42 as unknown as string,
    ]

    for (const input of inputs) {
      expect(await parseRecoveryKey(input)).toEqual({ ok: false, error: 'length' })
    }
  })

  it('error "charset": karakter di luar alfabet (U dan simbol) pada panjang yang benar', async () => {
    const chars = KNOWN_TEXT.replace(/-/g, '').split('')
    for (const bad of ['U', '!', '#', 'é']) {
      const copy = [...chars]
      copy[10] = bad
      expect(await parseRecoveryKey(copy.join(''))).toEqual({ ok: false, error: 'charset' })
    }
  })

  it('error "version": versi selain 1 walau checksum valid', async () => {
    for (const version of [0, 2, 255]) {
      expect(await parseRecoveryKey(await craft(version, testKeyBytes()))).toEqual({
        ok: false,
        error: 'version',
      })
    }
  })

  it('error "checksum": setiap penggantian satu karakter pada kunci uji terdeteksi', async () => {
    const chars = KNOWN_TEXT.replace(/-/g, '').split('')

    for (let i = 0; i < chars.length; i += 1) {
      const copy = [...chars]
      copy[i] = ALPHABET[(ALPHABET.indexOf(copy[i]) + 1) % 32]
      const parsed = await parseRecoveryKey(copy.join(''))
      // Penggantian pada posisi versi (karakter pertama) dapat berubah menjadi galat versi.
      expect(parsed.ok).toBe(false)
      expect(['checksum', 'version']).toContain(!parsed.ok && parsed.error)
    }
  })

  it('error "checksum": dua karakter bersebelahan tertukar', async () => {
    const chars = KNOWN_TEXT.replace(/-/g, '').split('')
    let tested = 0

    for (let i = 1; i < chars.length - 1; i += 1) {
      if (chars[i] === chars[i + 1]) continue
      const copy = [...chars]
      ;[copy[i], copy[i + 1]] = [copy[i + 1], copy[i]]
      expect(await parseRecoveryKey(copy.join(''))).toEqual({ ok: false, error: 'checksum' })
      tested += 1
    }
    expect(tested).toBeGreaterThan(40)
  })

  it('kunci acak lain yang diketik salah tidak pernah lolos sebagai kunci uji', async () => {
    const parsed = await parseRecoveryKey(await formatRecoveryKey(generateRecoveryKeyBytes()))

    expect(parsed.ok && [...parsed.key]).not.toEqual([...testKeyBytes()])
  })
})

describe('createRecoveryKeyHandle', () => {
  it('menghasilkan handle HKDF non-extractable yang hanya dapat dipakai untuk deriveKey', async () => {
    const handle = await createRecoveryKeyHandle(testKeyBytes())

    expect(handle.type).toBe('secret')
    expect(handle.algorithm.name).toBe('HKDF')
    expect(handle.extractable).toBe(false)
    expect([...handle.usages]).toEqual(['deriveKey'])
    await expect(crypto.subtle.exportKey('raw', handle)).rejects.toThrow()
  })

  it('menolak kunci yang bukan 32 byte sebagai rejection (bukan throw sinkron)', async () => {
    for (const size of [16, 64]) {
      let promise: Promise<CryptoKey> | undefined
      expect(() => (promise = createRecoveryKeyHandle(new Uint8Array(size)))).not.toThrow()
      await expect(promise).rejects.toThrow(RangeError)
    }
  })
})

describe('klasifikasi karakter Unicode (R5)', () => {
  const chars = () => KNOWN_TEXT.replace(/-/g, '').split('')
  const withChar = (replacement: string) => {
    const copy = chars()
    copy[10] = replacement
    return copy.join('')
  }

  it.each([
    ['ı (i tanpa titik) tidak dipetakan menjadi I lalu 1', 'ı'],
    ['ſ (s panjang) tidak dipetakan menjadi S', 'ſ'],
    ['ß tidak dipetakan menjadi SS (panjang tidak berubah)', 'ß'],
    ['emoji (dua unit UTF-16) dihitung satu karakter', '😀'],
    ['huruf Kiril yang mirip Latin', 'А'],
    ['huruf lebar penuh', 'Ａ'],
  ])('%s: charset, bukan length atau lolos', async (_name, bad) => {
    expect(await parseRecoveryKey(withChar(bad))).toEqual({ ok: false, error: 'charset' })
  })

  it('karakter sah yang digantikan ı tidak lagi diterima diam-diam', async () => {
    // KNOWN_TEXT memuat '1'; sebelumnya "ı" → "I" → "1" dan kunci lolos.
    const index = chars().indexOf('1')
    expect(index).toBeGreaterThanOrEqual(0)
    const copy = chars()
    copy[index] = 'ı'

    expect(await parseRecoveryKey(copy.join(''))).toEqual({ ok: false, error: 'charset' })
  })

  it('normalisasi hanya memetakan a-z ASCII; karakter lain dibiarkan', () => {
    expect(normalizeRecoveryKeyInput('ıſß😀é')).toBe('ıſß😀é')
    expect(normalizeRecoveryKeyInput('abc')).toBe('ABC')
  })

  it('panjang salah tetap error "length" walau memuat karakter asing', async () => {
    expect(await parseRecoveryKey(`${KNOWN_TEXT}😀`)).toEqual({ ok: false, error: 'length' })
  })
})

describe('createBackupKey (R1)', () => {
  it('mengikat handle dan kid sebagai satu nilai beku', async () => {
    const key = await createBackupKey(testKeyBytes(), '0123456789abcdef')

    expect(key.kid).toBe('0123456789abcdef')
    expect(key.handle.algorithm.name).toBe('HKDF')
    expect(key.handle.extractable).toBe(false)
    expect(Object.isFrozen(key)).toBe(true)
  })

  it('membuat kid baru bila tidak diberikan', async () => {
    const a = await createBackupKey(testKeyBytes())
    const b = await createBackupKey(testKeyBytes())

    expect(a.kid).toMatch(/^[0-9a-f]{16}$/)
    expect(a.kid).not.toBe(b.kid)
  })

  it('menolak kid tidak valid dan kunci bukan 32 byte sebagai rejection', async () => {
    await expect(createBackupKey(testKeyBytes(), 'XYZ')).rejects.toThrow(TypeError)
    await expect(createBackupKey(new Uint8Array(16))).rejects.toThrow(RangeError)
  })
})
