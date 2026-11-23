import { afterEach, describe, expect, it, vi } from 'vitest'

import { bytesEqual, samplePayload } from '@/test/backupFixtures'

import { PayloadError, UnsupportedBackupVersionError } from './errors'
import { gunzipBytes, gzipBytes } from './gzip'
import {
  assertPayloadMatchesHeader,
  parsePayload,
  packPayload,
  serializePayload,
  unpackPayload,
  validatePayloadStructure,
  type BackupPayload,
} from './payload'
import type { BackupHeader } from './envelope'

const enc = (value: unknown) => new TextEncoder().encode(JSON.stringify(value))
const text = (bytes: Uint8Array) => new TextDecoder().decode(bytes)

/** Payload tersiap sebagai objek JSON biasa (Date sebagai penanda `$d`) untuk dimanipulasi. */
const asJson = (payload = samplePayload()): Record<string, unknown> =>
  JSON.parse(text(serializePayload(payload)))

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('serializePayload dan parsePayload', () => {
  it('round-trip: Date bersarang pada log audit tetap Date, null tetap null', () => {
    const payload = samplePayload()

    const back = parsePayload(serializePayload(payload))

    expect(back).toEqual(payload)
    const log = back.tables.audit_logs[0]
    expect(log.before?.transactionDate).toBeInstanceOf(Date)
    expect(log.before?.notes).toBeNull()
    expect(back.tables.audit_logs[1].after?.deletedAt).toBeNull()
    expect(back.tables.transactions[1].deletedAt).toBeInstanceOf(Date)
    expect(back.createdAt).toBeInstanceOf(Date)
  })

  it('Sampah ikut dengan deletedAt dipertahankan; baris tanpa deletedAt tetap tanpa deletedAt', () => {
    const back = parsePayload(serializePayload(samplePayload()))

    expect(back.tables.transactions[0]).not.toHaveProperty('deletedAt')
    expect(back.tables.transactions[1].deletedAt?.toISOString()).toBe('2026-01-14T02:00:00.000Z')
  })

  it('Date disimpan sebagai penanda {"$d":ISO} (JSON biasa akan menjadikannya string)', () => {
    const json = text(serializePayload(samplePayload()))

    expect(json).toContain('{"$d":"2026-01-11T02:00:00.000Z"}')
    expect(JSON.parse(JSON.stringify(samplePayload())).createdAt).toBe('2026-01-15T03:30:00.000Z')
  })

  it('menolak objek data yang memakai kunci $d (tidak pernah boleh terbaca sebagai Date)', () => {
    const payload = samplePayload()
    payload.tables.audit_logs[0].after = { catatan: { $d: '2026-01-01T00:00:00.000Z' } }

    expect(() => serializePayload(payload)).toThrow(
      expect.objectContaining({ code: 'reserved-key' }),
    )
  })

  it.each<[string, Date]>([
    ['Date tidak valid', new Date('tidak valid')],
    ['tahun di atas 9999', new Date('+010000-01-01T00:00:00.000Z')],
    ['tahun negatif', new Date('-000001-01-01T00:00:00.000Z')],
  ])('menolak %s saat serialisasi', (_name, date) => {
    const payload = samplePayload()
    payload.tables.audit_logs[0].before = { transactionDate: date }

    expect(() => serializePayload(payload)).toThrow(
      expect.objectContaining({ code: 'invalid-date' }),
    )
  })

  it('byte hasil serialisasi konsisten untuk payload yang sama', () => {
    expect(bytesEqual(serializePayload(samplePayload()), serializePayload(samplePayload()))).toBe(
      true,
    )
  })

  it('JSON rusak, bukan UTF-8, atau akar bukan objek ditolak', () => {
    for (const bytes of [
      new TextEncoder().encode('{rusak'),
      Uint8Array.from([0xff, 0xfe, 0x00]),
      enc([]),
      enc('teks'),
      enc(null),
      new Uint8Array(0),
    ]) {
      expect(() => parsePayload(bytes)).toThrow(PayloadError)
    }
  })

  it('penanda Date tidak valid ditolak: bukan ISO UTC, zona waktu lain, tanggal mustahil, bukan string', () => {
    for (const bad of [
      '2026-01-15',
      '2026-01-15T10:30:00+07:00',
      '2026-13-45T00:00:00.000Z',
      12345,
      null,
    ]) {
      const json = asJson()
      ;(json.createdAt as Record<string, unknown>).$d = bad

      expect(() => parsePayload(enc(json))).toThrow(
        expect.objectContaining({ code: 'invalid-date' }),
      )
    }
  })
})

describe('validatePayloadStructure', () => {
  it('menerima payload yang sah', () => {
    expect(() => validatePayloadStructure(samplePayload())).not.toThrow()
  })

  it.each<[string, (json: Record<string, unknown>) => void, string]>([
    [
      'kunci tingkat atas tambahan',
      (j) => {
        j.ekstra = 1
      },
      'invalid-structure',
    ],
    [
      'kunci tingkat atas hilang',
      (j) => {
        delete j.manifest
      },
      'invalid-structure',
    ],
    [
      'nama format salah',
      (j) => {
        j.format = 'backup-lain'
      },
      'invalid-structure',
    ],
    [
      'formatVersion bukan angka',
      (j) => {
        j.formatVersion = '1'
      },
      'invalid-structure',
    ],
    [
      'appVersion tidak valid',
      (j) => {
        j.appVersion = '<x>'
      },
      'invalid-structure',
    ],
    [
      'dbSchemaVersion tidak valid',
      (j) => {
        j.dbSchemaVersion = -1
      },
      'invalid-structure',
    ],
    [
      'tables bukan objek',
      (j) => {
        j.tables = []
      },
      'invalid-structure',
    ],
    [
      'tabel hilang',
      (j) => {
        delete (j.tables as Record<string, unknown>).audit_logs
      },
      'invalid-structure',
    ],
    [
      'tabel bukan array',
      (j) => {
        ;(j.tables as Record<string, unknown>).categories = {}
      },
      'invalid-structure',
    ],
    [
      'tabel tak dikenal',
      (j) => {
        ;(j.tables as Record<string, unknown>).receipts = []
      },
      'unknown-table',
    ],
    [
      'manifest bukan objek',
      (j) => {
        j.manifest = 5
      },
      'invalid-structure',
    ],
    [
      'saldo manifest pecahan',
      (j) => {
        ;(j.manifest as Record<string, unknown>).currentBalance = 1.5
      },
      'invalid-structure',
    ],
    [
      'saldo manifest di luar batas aman',
      (j) => {
        ;(j.manifest as Record<string, unknown>).openingBalance = 2 ** 60
      },
      'invalid-structure',
    ],
    [
      'jumlah manifest tidak cocok',
      (j) => {
        ;(j.manifest as Record<string, Record<string, number>>).counts.transactions = 3
      },
      'manifest-mismatch',
    ],
    [
      'kunci counts tambahan',
      (j) => {
        ;(j.manifest as Record<string, Record<string, number>>).counts.receipts = 0
      },
      'invalid-structure',
    ],
  ])('menolak: %s', (_name, mutate, code) => {
    const json = asJson()
    mutate(json)

    expect(() => parsePayload(enc(json))).toThrow(
      expect.objectContaining({ name: 'PayloadError', code }),
    )
  })

  it.each(['security_credentials', 'backup_metadata', 'backup_keys', 'restore_snapshots'])(
    'menolak payload yang memuat tabel terlarang %s',
    (name) => {
      const json = asJson()
      ;(json.tables as Record<string, unknown>)[name] = []

      expect(() => parsePayload(enc(json))).toThrow(
        expect.objectContaining({ code: 'forbidden-table' }),
      )
    },
  )

  it('versi payload yang lebih baru ditolak sebagai versi tidak didukung', () => {
    const json = asJson()
    json.formatVersion = 2

    expect(() => parsePayload(enc(json))).toThrow(UnsupportedBackupVersionError)
  })

  it('serializePayload juga menolak struktur yang tidak valid (tidak menulis backup rusak)', () => {
    const payload = samplePayload()
    ;(payload.tables as Record<string, unknown>).security_credentials = []

    expect(() => serializePayload(payload)).toThrow(
      expect.objectContaining({ code: 'forbidden-table' }),
    )
  })

  it('isi baris tidak divalidasi di sini (T3/OPEN 7): baris aneh lolos struktur', () => {
    const payload = samplePayload()
    ;(payload.tables.transactions as unknown[]).push({ sembarang: true })
    payload.manifest.counts.transactions = 3

    expect(() => validatePayloadStructure(payload)).not.toThrow()
  })
})

describe('assertPayloadMatchesHeader', () => {
  const header = (payload: BackupPayload): BackupHeader => ({
    formatVersion: payload.formatVersion,
    encVersion: 1,
    backupId: '11111111-1111-4111-8111-111111111111',
    createdAt: payload.createdAt.toISOString(),
    kid: '0123456789abcdef',
    appVersion: payload.appVersion,
    dbSchemaVersion: payload.dbSchemaVersion,
    compression: 'none',
    kdf: { name: 'HKDF-SHA-256', salt: '', info: '' },
    wrap: { alg: 'AES-256-GCM', iv: '', wrappedDek: '' },
    payload: { alg: 'AES-256-GCM', iv: '' },
  })

  it('lolos bila konsisten dan menolak setiap perbedaan', () => {
    const payload = samplePayload()

    expect(() => assertPayloadMatchesHeader(header(payload), payload)).not.toThrow()
    for (const change of [
      { dbSchemaVersion: 4 },
      { appVersion: '9.9.9' },
      { createdAt: '2026-01-15T03:30:00.001Z' },
      { formatVersion: 2 },
    ]) {
      expect(() => assertPayloadMatchesHeader({ ...header(payload), ...change }, payload)).toThrow(
        expect.objectContaining({ code: 'header-mismatch' }),
      )
    }
  })
})

describe('packPayload dan unpackPayload (gzip)', () => {
  it('memakai gzip bila tersedia dan round-trip utuh', async () => {
    const payload = samplePayload()

    const { bytes, compression } = await packPayload(payload)

    expect(compression).toBe('gzip')
    expect([bytes[0], bytes[1]]).toEqual([0x1f, 0x8b])
    expect(await unpackPayload(bytes, 'gzip')).toEqual(payload)
  })

  it('tanpa CompressionStream: byte apa adanya dengan compression none', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    const payload = samplePayload()

    const { bytes, compression } = await packPayload(payload)

    expect(compression).toBe('none')
    expect(await unpackPayload(bytes, 'none')).toEqual(payload)
  })

  it('payload bergzip tanpa dukungan dekompresi: galat jelas, bukan crash', async () => {
    const { bytes } = await packPayload(samplePayload())
    vi.stubGlobal('DecompressionStream', undefined)

    await expect(unpackPayload(bytes, 'gzip')).rejects.toMatchObject({
      code: 'compression-unavailable',
    })
  })

  it('gzip rusak atau terpotong ditolak', async () => {
    const { bytes } = await packPayload(samplePayload())
    const corrupt = new Uint8Array(bytes)
    corrupt[corrupt.length - 8] ^= 0xff

    await expect(unpackPayload(bytes.slice(0, bytes.length - 6), 'gzip')).rejects.toMatchObject({
      code: 'decompress-failed',
    })
    await expect(unpackPayload(bytes.slice(0, 5), 'gzip')).rejects.toMatchObject({
      code: 'decompress-failed',
    })
    await expect(unpackPayload(corrupt, 'gzip')).rejects.toMatchObject({
      code: 'decompress-failed',
    })
    await expect(
      unpackPayload(new TextEncoder().encode('bukan gzip'), 'gzip'),
    ).rejects.toMatchObject({ code: 'decompress-failed' })
  })

  it('bom kompresi: keluaran dibatasi dan dihentikan saat melewati batas', async () => {
    const zeros = new Uint8Array(4 * 1024 * 1024)
    const bomb = await gzipBytes(zeros, 10 * 1024 * 1024)

    expect(bomb.length).toBeLessThan(10_000)
    await expect(gunzipBytes(bomb, 1024)).rejects.toMatchObject({ code: 'too-large' })
    expect((await gunzipBytes(bomb, zeros.length)).length).toBe(zeros.length)
  })

  it('byte tidak terkompresi melewati batas ditolak', async () => {
    await expect(
      unpackPayload(new Uint8Array(256 * 1024 * 1024 + 1), 'none'),
    ).rejects.toMatchObject({ code: 'too-large' })
  })
})

describe('tanggal kanonik (R2)', () => {
  it.each([
    '2026-02-30T00:00:00.000Z',
    '2025-02-29T00:00:00.000Z',
    '2026-04-31T00:00:00.000Z',
    '2026-01-15T24:00:00.000Z',
    '2026-00-10T00:00:00.000Z',
    '2026-01-15T00:60:00.000Z',
  ])('penanda Date %s ditolak sebagai invalid-date', (bad) => {
    const json = asJson()
    ;(json.createdAt as Record<string, unknown>).$d = bad

    expect(() => parsePayload(enc(json))).toThrow(expect.objectContaining({ code: 'invalid-date' }))
  })

  it('tanggal kabisat yang sah (29 Februari 2024) tetap diterima dan kembali identik', () => {
    const json = asJson()
    ;(json.createdAt as Record<string, unknown>).$d = '2024-02-29T00:00:00.000Z'

    expect(parsePayload(enc(json)).createdAt.toISOString()).toBe('2024-02-29T00:00:00.000Z')
  })
})

describe('angka non-finite (R3)', () => {
  it.each([
    ['NaN', Number.NaN],
    ['Infinity', Number.POSITIVE_INFINITY],
    ['-Infinity', Number.NEGATIVE_INFINITY],
  ])('%s pada baris ditolak, bukan diam-diam menjadi null', (_name, value) => {
    const payload = samplePayload()
    payload.tables.audit_logs[0].after = { jumlah: value }

    expect(() => serializePayload(payload)).toThrow(
      expect.objectContaining({ code: 'non-finite-number' }),
    )
  })

  it('NaN pada kolom transaksi dan pada array bersarang juga ditolak', () => {
    const tx = samplePayload()
    tx.tables.transactions[0].amount = Number.NaN
    const nested = samplePayload()
    nested.tables.audit_logs[0].after = { daftar: [1, Number.POSITIVE_INFINITY] }

    for (const payload of [tx, nested]) {
      expect(() => serializePayload(payload)).toThrow(
        expect.objectContaining({ code: 'non-finite-number' }),
      )
    }
  })
})

describe('versi payload diperiksa sebelum struktur (M1)', () => {
  it('versi baru dengan kunci tambahan dan struktur berbeda: UnsupportedBackupVersionError', () => {
    for (const json of [
      { ...asJson(), formatVersion: 2, ekstra: { baru: true } },
      { formatVersion: 2 },
      { formatVersion: 2, format: 'nadi-backup', tables: 'bentuk lain' },
      { ...asJson(), formatVersion: 0 },
    ]) {
      const error = (() => {
        try {
          parsePayload(enc(json))
        } catch (e) {
          return e
        }
      })()

      expect(error).toBeInstanceOf(UnsupportedBackupVersionError)
      expect((error as UnsupportedBackupVersionError).kind).toBe('payload')
    }
  })

  it('formatVersion bukan angka atau hilang tetap invalid-structure', () => {
    const missing = asJson()
    delete missing.formatVersion

    for (const json of [{ ...asJson(), formatVersion: '2' }, missing]) {
      expect(() => parsePayload(enc(json))).toThrow(
        expect.objectContaining({ code: 'invalid-structure' }),
      )
    }
  })
})

describe('batas dekompresi 32 MiB (R4)', () => {
  const LIMIT = 32 * 1024 * 1024

  it('batas yang berlaku adalah 32 MiB: tepat batas lolos, satu byte lebih ditolak', async () => {
    const { MAX_UNCOMPRESSED_BYTES } = await import('./payload')
    expect(MAX_UNCOMPRESSED_BYTES).toBe(LIMIT)

    const bomb = await gzipBytes(new Uint8Array(LIMIT + 1), LIMIT + 1)
    const exact = await gzipBytes(new Uint8Array(LIMIT), LIMIT)

    await expect(unpackPayload(bomb, 'gzip')).rejects.toMatchObject({ code: 'too-large' })
    expect((await gunzipBytes(exact, LIMIT)).length).toBe(LIMIT)
    await expect(unpackPayload(new Uint8Array(LIMIT + 1), 'none')).rejects.toMatchObject({
      code: 'too-large',
    })
  })

  it('dihentikan saat dekompresi berjalan: aliran tak berujung berhenti dan dibatalkan', async () => {
    let pulls = 0
    let cancelled = false
    class EndlessDecompression {
      readable = new ReadableStream<Uint8Array>({
        pull(controller) {
          pulls += 1
          controller.enqueue(new Uint8Array(1024 * 1024))
        },
        cancel() {
          cancelled = true
        },
      })
      writable = new WritableStream<Uint8Array>()
    }
    vi.stubGlobal('DecompressionStream', EndlessDecompression)

    await expect(unpackPayload(new Uint8Array(10), 'gzip')).rejects.toMatchObject({
      code: 'too-large',
    })

    expect(cancelled).toBe(true)
    // 32 potongan 1 MiB muat; potongan ke-33 melewati batas. Antrean internal boleh membaca
    // beberapa lebih awal, tetapi tidak tanpa batas.
    expect(pulls).toBeGreaterThanOrEqual(33)
    expect(pulls).toBeLessThan(40)
  })
})

describe('fungsi Promise: galat sinkron menjadi rejection (R6)', () => {
  it('gzipBytes dan gunzipBytes tanpa CompressionStream', async () => {
    vi.stubGlobal('CompressionStream', undefined)
    vi.stubGlobal('DecompressionStream', undefined)

    for (const call of [
      () => gzipBytes(new Uint8Array(1), 10),
      () => gunzipBytes(new Uint8Array(1), 10),
    ]) {
      let promise: Promise<unknown> | undefined
      expect(() => (promise = call())).not.toThrow()
      await expect(promise).rejects.toMatchObject({ code: 'compression-unavailable' })
    }
  })
})
