import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  decryptPayload,
  deriveKek,
  generateDek,
  importHkdfHandle,
  WebCryptoUnavailableError,
  unwrapDek,
  wrapDek,
} from '@/core/platform/crypto/backupCrypto'
import {
  bytesEqual,
  makeHandle,
  newBackupId,
  randomPlaintext,
  testKeyBytes,
} from '@/test/backupFixtures'

import { decryptBackup, encryptBackup, type EncryptBackupInput } from './backupCipher'
import { BackupDecryptError, BackupFormatError, UnsupportedBackupVersionError } from './errors'
import {
  encodeEnvelope,
  FILE_MAGIC,
  kekInfo,
  MAX_FILE_BYTES,
  MAX_HEADER_BYTES,
  parseEnvelope,
  toBase64,
  wrapAad,
  type BackupHeader,
} from './envelope'
import { createBackupKey } from './recoveryKey'

const PLAINTEXT = new TextEncoder().encode('{"contoh":"data keuangan uji"}')

async function setup(overrides: Partial<EncryptBackupInput> = {}) {
  const { handle, kid } = await makeHandle()
  const backupId = newBackupId()
  const input: EncryptBackupInput = {
    plaintext: PLAINTEXT,
    handle,
    kid,
    backupId,
    createdAt: new Date('2026-01-15T03:30:00.000Z'),
    appVersion: '0.1.0',
    dbSchemaVersion: 3,
    compression: 'none',
    ...overrides,
  }
  return { handle, kid, backupId, input, file: await encryptBackup(input) }
}

/** Membongkar berkas menjadi header (objek), byte header, dan ciphertext untuk dimanipulasi. */
function split(file: Uint8Array) {
  const { header, headerBytes, ciphertext } = parseEnvelope(file)
  return { header, headerBytes, ciphertext }
}

/** Membangun ulang berkas dari header yang diubah (byte header baru ikut menjadi byte file). */
function rebuild(file: Uint8Array, mutate: (header: BackupHeader) => void): Uint8Array {
  const { header, ciphertext } = split(file)
  const copy = structuredClone(header)
  mutate(copy)
  return encodeEnvelope(new TextEncoder().encode(JSON.stringify(copy)), ciphertext)
}

const withLength = (file: Uint8Array, headerLength: number): Uint8Array => {
  const copy = new Uint8Array(file)
  new DataView(copy.buffer).setUint32(FILE_MAGIC.length, headerLength, false)
  return copy
}

describe('encryptBackup dan decryptBackup', () => {
  it('round-trip: header utuh dan plaintext identik', async () => {
    const { handle, file, backupId, kid } = await setup()

    const { header, plaintext } = await decryptBackup(file, handle)

    expect(bytesEqual(plaintext, PLAINTEXT)).toBe(true)
    expect(header).toMatchObject({
      formatVersion: 1,
      encVersion: 1,
      backupId,
      kid,
      createdAt: '2026-01-15T03:30:00.000Z',
      appVersion: '0.1.0',
      dbSchemaVersion: 3,
      compression: 'none',
      kdf: { name: 'HKDF-SHA-256', info: kekInfo(kid) },
      wrap: { alg: 'AES-256-GCM' },
      payload: { alg: 'AES-256-GCM' },
    })
  })

  it('round-trip: payload kosong dan payload besar (1 MiB acak)', async () => {
    const { handle, kid } = await makeHandle()
    for (const plaintext of [new Uint8Array(0), randomPlaintext(1024 * 1024)]) {
      const file = await encryptBackup({
        plaintext,
        handle,
        kid,
        backupId: newBackupId(),
        createdAt: new Date(),
        appVersion: '0.1.0',
        dbSchemaVersion: 3,
        compression: 'none',
      })

      const result = await decryptBackup(file, handle)

      expect(bytesEqual(result.plaintext, plaintext)).toBe(true)
    }
  })

  it('struktur berkas: magic, panjang header big-endian, header JSON UTF-8, lalu ciphertext + tag', async () => {
    const { file } = await setup()
    const length = new DataView(file.buffer).getUint32(FILE_MAGIC.length, false)

    expect([...file.slice(0, FILE_MAGIC.length)]).toEqual([...FILE_MAGIC])
    expect(length).toBeGreaterThan(100)
    expect(length).toBeLessThanOrEqual(MAX_HEADER_BYTES)
    const header = JSON.parse(new TextDecoder().decode(file.slice(12, 12 + length)))
    expect(Object.keys(header)).toEqual([
      'formatVersion',
      'encVersion',
      'backupId',
      'createdAt',
      'kid',
      'appVersion',
      'dbSchemaVersion',
      'compression',
      'kdf',
      'wrap',
      'payload',
    ])
    expect(file.length - 12 - length).toBe(PLAINTEXT.length + 16)
  })

  it('byte header persis seperti tersimpan menjadi AAD payload; satu byte berbeda gagal', async () => {
    const { handle, file } = await setup()
    const { header, headerBytes, ciphertext } = split(file)
    const kek = await deriveKek(
      handle,
      Uint8Array.from(atob(header.kdf.salt), (c) => c.charCodeAt(0)),
      new TextEncoder().encode(header.kdf.info),
    )
    const dek = await unwrapDek(
      Uint8Array.from(atob(header.wrap.wrappedDek), (c) => c.charCodeAt(0)),
      kek,
      Uint8Array.from(atob(header.wrap.iv), (c) => c.charCodeAt(0)),
      wrapAad(header.backupId, header.kid),
    )
    const iv = Uint8Array.from(atob(header.payload.iv), (c) => c.charCodeAt(0))

    const ok = await decryptPayload(dek, iv, headerBytes, ciphertext)
    const tweaked = new Uint8Array(headerBytes)
    tweaked[0] ^= 1

    expect(bytesEqual(ok, PLAINTEXT)).toBe(true)
    await expect(decryptPayload(dek, iv, tweaked, ciphertext)).rejects.toThrow()
  })

  it('AAD pembungkus mengikat backupId dan kid', async () => {
    const { handle, file } = await setup()
    const { header } = split(file)
    const kek = await deriveKek(
      handle,
      Uint8Array.from(atob(header.kdf.salt), (c) => c.charCodeAt(0)),
      new TextEncoder().encode(header.kdf.info),
    )
    const wrapped = Uint8Array.from(atob(header.wrap.wrappedDek), (c) => c.charCodeAt(0))
    const iv = Uint8Array.from(atob(header.wrap.iv), (c) => c.charCodeAt(0))

    await expect(
      unwrapDek(wrapped, kek, iv, wrapAad(header.backupId, header.kid)),
    ).resolves.toBeDefined()
    await expect(unwrapDek(wrapped, kek, iv, wrapAad(newBackupId(), header.kid))).rejects.toThrow()
    await expect(
      unwrapDek(wrapped, kek, iv, wrapAad(header.backupId, 'ffffffffffffffff')),
    ).rejects.toThrow()
  })

  it('setiap backup memakai salt, IV wrap, IV payload, DEK terbungkus, dan ciphertext yang baru', async () => {
    const { handle, kid } = await makeHandle()
    const backupId = newBackupId()
    const files = await Promise.all(
      Array.from({ length: 25 }, () =>
        encryptBackup({
          plaintext: PLAINTEXT,
          handle,
          kid,
          backupId,
          createdAt: new Date('2026-01-15T03:30:00.000Z'),
          appVersion: '0.1.0',
          dbSchemaVersion: 3,
          compression: 'none',
        }),
      ),
    )

    const parsed = files.map((file) => split(file))

    for (const pick of [
      (p: (typeof parsed)[number]) => p.header.kdf.salt,
      (p: (typeof parsed)[number]) => p.header.wrap.iv,
      (p: (typeof parsed)[number]) => p.header.payload.iv,
      (p: (typeof parsed)[number]) => p.header.wrap.wrappedDek,
      (p: (typeof parsed)[number]) => toBase64(p.ciphertext),
    ]) {
      expect(new Set(parsed.map(pick)).size).toBe(25)
    }
  })

  it('tidak membaca atau mengubah berkas masukan dan dapat dibuka berulang', async () => {
    const { handle, file } = await setup()
    const before = new Uint8Array(file)

    await decryptBackup(file, handle)
    await decryptBackup(file, handle)

    expect(bytesEqual(file, before)).toBe(true)
  })

  it('Recovery Key yang salah: BackupDecryptError generik tanpa membocorkan apa pun', async () => {
    const { file } = await setup()
    const other = await importHkdfHandle(testKeyBytes())

    const error = await decryptBackup(file, other).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(BackupDecryptError)
    expect((error as Error).message).toBe(
      'Backup tidak dapat dibuka: Recovery Key salah atau berkas rusak.',
    )
  })

  it.each([0, 1, 40, 200, -1])(
    'ciphertext dimodifikasi 1 bit (posisi %i, -1 = byte tag terakhir)',
    async (position) => {
      const { handle, file } = await setup()
      const { headerBytes } = split(file)
      const tampered = new Uint8Array(file)
      const index =
        position < 0
          ? tampered.length - 1
          : 12 + headerBytes.length + Math.min(position, PLAINTEXT.length - 1)
      tampered[index] ^= 0x01

      await expect(decryptBackup(tampered, handle)).rejects.toBeInstanceOf(BackupDecryptError)
    },
  )

  it('ciphertext terpotong 1 byte atau lebih gagal; di bawah ukuran tag ditolak sebagai format', async () => {
    const { handle, file } = await setup()

    await expect(decryptBackup(file.slice(0, -1), handle)).rejects.toBeInstanceOf(
      BackupDecryptError,
    )
    // Sisa ciphertext < 16 byte (ukuran tag): ditolak sebagai format, sebelum kripto.
    const { headerBytes } = split(file)
    await expect(
      decryptBackup(file.slice(0, 12 + headerBytes.length + 10), handle),
    ).rejects.toMatchObject({
      code: 'ciphertext-too-short',
    })
    await expect(decryptBackup(file.slice(0, 20), handle)).rejects.toBeInstanceOf(BackupFormatError)
  })

  it('ciphertext ditambah byte di belakang gagal', async () => {
    const { handle, file } = await setup()

    await expect(decryptBackup(Uint8Array.from([...file, 0]), handle)).rejects.toBeInstanceOf(
      BackupDecryptError,
    )
  })

  it('header dimodifikasi (nilai sah tetapi byte berbeda): AAD tidak cocok', async () => {
    const { handle, file } = await setup()

    const changedDate = rebuild(file, (h) => {
      h.createdAt = '2026-01-15T03:30:00.001Z'
    })
    const changedApp = rebuild(file, (h) => {
      h.appVersion = '9.9.9'
    })
    const changedSchema = rebuild(file, (h) => {
      h.dbSchemaVersion = 4
    })
    const changedCompression = rebuild(file, (h) => {
      h.compression = 'gzip'
    })

    for (const tampered of [changedDate, changedApp, changedSchema, changedCompression]) {
      await expect(decryptBackup(tampered, handle)).rejects.toBeInstanceOf(BackupDecryptError)
    }
  })

  it('header diformat ulang (spasi) walau isi sama: byte berbeda sehingga AAD tidak cocok', async () => {
    const { handle, file } = await setup()
    const { header, ciphertext } = split(file)
    const spaced = new TextEncoder().encode(JSON.stringify(header, null, 1))

    await expect(decryptBackup(encodeEnvelope(spaced, ciphertext), handle)).rejects.toBeInstanceOf(
      BackupDecryptError,
    )
  })

  it('backupId atau kid diganti: gagal (AAD pembungkus dan/atau KEK berbeda)', async () => {
    const { handle, file } = await setup()

    const otherId = rebuild(file, (h) => {
      h.backupId = newBackupId()
    })
    const otherKid = rebuild(file, (h) => {
      h.kid = '0123456789abcdef'
      h.kdf.info = kekInfo(h.kid)
    })

    await expect(decryptBackup(otherId, handle)).rejects.toBeInstanceOf(BackupDecryptError)
    await expect(decryptBackup(otherKid, handle)).rejects.toBeInstanceOf(BackupDecryptError)
  })

  it('wrappedDek dimodifikasi 1 bit: gagal', async () => {
    const { handle, file } = await setup()

    const tampered = rebuild(file, (h) => {
      const bytes = Uint8Array.from(atob(h.wrap.wrappedDek), (c) => c.charCodeAt(0))
      bytes[5] ^= 1
      h.wrap.wrappedDek = toBase64(bytes)
    })

    await expect(decryptBackup(tampered, handle)).rejects.toBeInstanceOf(BackupDecryptError)
  })

  it('blok kdf dan wrap dari backup lain ditempel: gagal', async () => {
    const { handle, kid, file } = await setup()
    const other = await encryptBackup({
      plaintext: PLAINTEXT,
      handle,
      kid,
      backupId: newBackupId(),
      createdAt: new Date('2026-01-15T03:30:00.000Z'),
      appVersion: '0.1.0',
      dbSchemaVersion: 3,
      compression: 'none',
    })
    const donor = split(other).header

    const swapped = rebuild(file, (h) => {
      h.kdf = donor.kdf
      h.wrap = donor.wrap
    })

    await expect(decryptBackup(swapped, handle)).rejects.toBeInstanceOf(BackupDecryptError)
  })

  it('IV payload diganti: gagal', async () => {
    const { handle, file } = await setup()
    const other = split(await setup().then((s) => s.file)).header

    const tampered = rebuild(file, (h) => {
      h.payload.iv = other.payload.iv
    })

    await expect(decryptBackup(tampered, handle)).rejects.toBeInstanceOf(BackupDecryptError)
  })
})

describe('validasi struktur, versi, dan ukuran sebelum kripto', () => {
  it.each([
    ['kosong', new Uint8Array(0)],
    ['1 byte', new Uint8Array(1)],
    ['hanya magic', Uint8Array.from(FILE_MAGIC)],
    ['12 byte prefiks', new Uint8Array(12)],
  ])('berkas terlalu kecil: %s', async (_name, bytes) => {
    const { handle } = await makeHandle()

    await expect(decryptBackup(bytes, handle)).rejects.toMatchObject({
      name: 'BackupFormatError',
      code: 'too-small',
    })
  })

  it('magic salah', async () => {
    const { handle, file } = await setup()
    const bad = new Uint8Array(file)
    bad[0] ^= 0xff

    await expect(decryptBackup(bad, handle)).rejects.toMatchObject({ code: 'bad-magic' })
  })

  it('panjang header nol, melebihi batas, atau melebihi ukuran berkas', async () => {
    const { handle, file } = await setup()

    for (const length of [0, MAX_HEADER_BYTES + 1, 0xffffffff, file.length]) {
      await expect(decryptBackup(withLength(file, length), handle)).rejects.toMatchObject({
        code: 'header-length',
      })
    }
  })

  it('header bukan UTF-8, bukan JSON, atau bukan objek', async () => {
    const { handle, file } = await setup()
    const { ciphertext } = split(file)
    const headers: Uint8Array[] = [
      Uint8Array.from([0xff, 0xfe, 0xfd, 0x80]),
      new TextEncoder().encode('{tidak json'),
      new TextEncoder().encode('[]'),
      new TextEncoder().encode('"teks"'),
      new TextEncoder().encode('null'),
      new TextEncoder().encode('{}'),
    ]

    for (const header of headers) {
      await expect(decryptBackup(encodeEnvelope(header, ciphertext), handle)).rejects.toMatchObject(
        {
          code: 'header-invalid',
        },
      )
    }
  })

  it('byte acak sepanjang berkas nyata ditolak sebagai format, bukan gagal dekripsi', async () => {
    const { handle } = await makeHandle()

    await expect(decryptBackup(randomPlaintext(500), handle)).rejects.toBeInstanceOf(
      BackupFormatError,
    )
  })

  it('versi format atau enkripsi tidak dikenal', async () => {
    const { handle, file } = await setup()

    for (const [mutate, kind] of [
      [
        (h: BackupHeader) => {
          h.formatVersion = 2
        },
        'format',
      ],
      [
        (h: BackupHeader) => {
          h.formatVersion = 0
        },
        'format',
      ],
      [
        (h: BackupHeader) => {
          h.encVersion = 2
        },
        'encryption',
      ],
    ] as const) {
      const error = await decryptBackup(rebuild(file, mutate), handle).catch((e: unknown) => e)
      expect(error).toBeInstanceOf(UnsupportedBackupVersionError)
      expect((error as UnsupportedBackupVersionError).kind).toBe(kind)
    }
  })

  it.each<[string, (h: BackupHeader) => void]>([
    [
      'versi bukan angka',
      (h) => {
        ;(h as unknown as Record<string, unknown>).formatVersion = '1'
      },
    ],
    [
      'kunci tambahan',
      (h) => {
        ;(h as unknown as Record<string, unknown>).extra = 1
      },
    ],
    [
      'kunci tambahan di kdf',
      (h) => {
        ;(h.kdf as Record<string, unknown>).extra = 1
      },
    ],
    [
      'kompresi tak dikenal',
      (h) => {
        ;(h as unknown as Record<string, unknown>).compression = 'zip'
      },
    ],
    [
      'kdf.name salah',
      (h) => {
        h.kdf.name = 'PBKDF2'
      },
    ],
    [
      'wrap.alg salah',
      (h) => {
        h.wrap.alg = 'AES-128-GCM'
      },
    ],
    [
      'payload.alg salah',
      (h) => {
        h.payload.alg = 'AES-KW'
      },
    ],
    [
      'info tidak terikat ke kid',
      (h) => {
        h.kdf.info = 'nadi-backup-kek-v1|ffffffffffffffff'
      },
    ],
    [
      'backupId bukan UUID',
      (h) => {
        h.backupId = 'bukan-uuid'
      },
    ],
    [
      'kid bukan 16 heksa',
      (h) => {
        h.kid = 'XYZ'
        h.kdf.info = kekInfo('XYZ')
      },
    ],
    [
      'createdAt bukan ISO UTC',
      (h) => {
        h.createdAt = '2026-01-15T10:30:00+07:00'
      },
    ],
    [
      'createdAt tanggal mustahil',
      (h) => {
        h.createdAt = '2026-13-45T99:99:99.000Z'
      },
    ],
    [
      'appVersion berbahaya',
      (h) => {
        h.appVersion = '<script>'
      },
    ],
    [
      'dbSchemaVersion nol',
      (h) => {
        h.dbSchemaVersion = 0
      },
    ],
    [
      'dbSchemaVersion pecahan',
      (h) => {
        h.dbSchemaVersion = 1.5
      },
    ],
    [
      'salt 15 byte',
      (h) => {
        h.kdf.salt = toBase64(new Uint8Array(15))
      },
    ],
    [
      'iv wrap 16 byte',
      (h) => {
        h.wrap.iv = toBase64(new Uint8Array(16))
      },
    ],
    [
      'wrappedDek 32 byte',
      (h) => {
        h.wrap.wrappedDek = toBase64(new Uint8Array(32))
      },
    ],
    [
      'iv payload 8 byte',
      (h) => {
        h.payload.iv = toBase64(new Uint8Array(8))
      },
    ],
    [
      'base64 tidak valid',
      (h) => {
        h.kdf.salt = '!!!!!!!!!!!!!!!!!!!!!!=='
      },
    ],
    [
      'base64 tidak kanonik',
      (h) => {
        h.kdf.salt = h.kdf.salt.replace(/.==$/, 'B==')
      },
    ],
    [
      'salt bukan string',
      (h) => {
        ;(h.kdf as unknown as Record<string, unknown>).salt = 5
      },
    ],
  ])('parameter header tidak valid: %s', async (_name, mutate) => {
    const { handle, file } = await setup()

    await expect(decryptBackup(rebuild(file, mutate), handle)).rejects.toBeInstanceOf(
      BackupFormatError,
    )
  })

  it('berkas melebihi batas ukuran ditolak sebelum kripto', async () => {
    const { handle } = await makeHandle()

    await expect(decryptBackup(new Uint8Array(MAX_FILE_BYTES + 1), handle)).rejects.toMatchObject({
      code: 'too-large',
    })
  })

  it('enkripsi menolak payload yang pasti melebihi batas berkas', async () => {
    const { input } = await setup()

    await expect(
      encryptBackup({ ...input, plaintext: new Uint8Array(MAX_FILE_BYTES) }),
    ).rejects.toMatchObject({ code: 'too-large' })
  })
})

describe('validasi masukan dan handle', () => {
  it('menolak metadata yang tidak valid saat enkripsi', async () => {
    const { input } = await setup()
    const bad: Partial<EncryptBackupInput>[] = [
      { kid: 'bukan-kid' },
      { backupId: '123' },
      { appVersion: '' },
      { dbSchemaVersion: 0 },
      { compression: 'zip' as 'gzip' },
      { createdAt: new Date('tidak valid') },
      { createdAt: '2026-01-15' as unknown as Date },
      { plaintext: 'teks' as unknown as Uint8Array },
    ]

    for (const override of bad) {
      await expect(encryptBackup({ ...input, ...override })).rejects.toThrow(TypeError)
    }
  })

  it('menolak handle yang bukan handle HKDF non-extractable', async () => {
    const { input, file } = await setup()
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
    ])
    const extractableHkdfLike = { ...input.handle, extractable: true } as CryptoKey

    await expect(encryptBackup({ ...input, handle: aes })).rejects.toThrow(TypeError)
    await expect(decryptBackup(file, aes)).rejects.toThrow(TypeError)
    await expect(decryptBackup(file, extractableHkdfLike)).rejects.toThrow(TypeError)
    await expect(decryptBackup(file, null as unknown as CryptoKey)).rejects.toThrow(TypeError)
  })

  it('tidak mencatat apa pun ke console selama enkripsi, dekripsi, dan kegagalan', async () => {
    const spies = (['log', 'info', 'warn', 'error', 'debug'] as const).map((level) =>
      vi.spyOn(console, level).mockImplementation(() => undefined),
    )
    const { handle, file } = await setup()
    await decryptBackup(file, handle)
    await decryptBackup(file.slice(0, -1), handle).catch(() => undefined)
    await decryptBackup(new Uint8Array(3), handle).catch(() => undefined)

    for (const spy of spies) expect(spy).not.toHaveBeenCalled()
  })
})

describe('sifat kunci Web Crypto (Tech Spec 9.3)', () => {
  it('handle: HKDF non-extractable; KEK: AES-GCM 256 non-extractable untuk wrap/unwrap saja', async () => {
    const handle = await importHkdfHandle(testKeyBytes())

    const kek = await deriveKek(handle, new Uint8Array(16), new TextEncoder().encode('konteks'))

    expect(handle.extractable).toBe(false)
    expect([...handle.usages]).toEqual(['deriveKey'])
    expect(kek.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 })
    expect(kek.extractable).toBe(false)
    expect([...kek.usages].sort()).toEqual(['unwrapKey', 'wrapKey'])
    await expect(crypto.subtle.exportKey('raw', kek)).rejects.toThrow()
  })

  it('DEK saat backup: AES-GCM 256, extractable hanya agar dapat dibungkus, usage encrypt saja', async () => {
    const dek = await generateDek()

    expect(dek.algorithm).toMatchObject({ name: 'AES-GCM', length: 256 })
    expect(dek.extractable).toBe(true)
    expect([...dek.usages]).toEqual(['encrypt'])
  })

  it('DEK hasil unwrap: non-extractable, hanya decrypt, tidak dapat diekspor atau dipakai mengenkripsi', async () => {
    const handle = await importHkdfHandle(testKeyBytes())
    const kek = await deriveKek(handle, new Uint8Array(16), new TextEncoder().encode('k'))
    const dek = await generateDek()
    const iv = new Uint8Array(12)
    const aad = new TextEncoder().encode('aad')
    const wrapped = await wrapDek(dek, kek, iv, aad)

    const unwrapped = await unwrapDek(wrapped, kek, iv, aad)

    expect(wrapped).toHaveLength(48)
    expect(unwrapped.extractable).toBe(false)
    expect([...unwrapped.usages]).toEqual(['decrypt'])
    await expect(crypto.subtle.exportKey('raw', unwrapped)).rejects.toThrow()
    await expect(
      crypto.subtle.encrypt({ name: 'AES-GCM', iv }, unwrapped, new Uint8Array(1)),
    ).rejects.toThrow()
  })

  it('HKDF deterministik: handle, salt, dan info yang sama menghasilkan KEK yang sama; yang lain berbeda', async () => {
    const handle = await importHkdfHandle(testKeyBytes())
    const otherHandle = await importHkdfHandle(Uint8Array.from(testKeyBytes(), (b) => b ^ 1))
    const dek = await generateDek()
    const iv = new Uint8Array(12)
    const aad = new Uint8Array(4)
    const salt = Uint8Array.from({ length: 16 }, (_, i) => i)
    const info = new TextEncoder().encode('nadi-backup-kek-v1|0123456789abcdef')
    const wrapWith = async (h: CryptoKey, s: Uint8Array, i: Uint8Array) =>
      wrapDek(dek, await deriveKek(h, s, i), iv, aad)

    const base = await wrapWith(handle, salt, info)

    expect(bytesEqual(await wrapWith(handle, salt, info), base)).toBe(true)
    expect(
      bytesEqual(
        await wrapWith(
          handle,
          Uint8Array.from(salt, (b) => b ^ 1),
          info,
        ),
        base,
      ),
    ).toBe(false)
    expect(bytesEqual(await wrapWith(handle, salt, new TextEncoder().encode('lain')), base)).toBe(
      false,
    )
    expect(bytesEqual(await wrapWith(otherHandle, salt, info), base)).toBe(false)
  })
})

describe('versi diperiksa sebelum struktur header (M1)', () => {
  const withHeader = (file: Uint8Array, header: unknown) =>
    encodeEnvelope(new TextEncoder().encode(JSON.stringify(header)), split(file).ciphertext)

  it.each<[string, Record<string, unknown>, 'format' | 'encryption']>([
    [
      'versi format baru dengan field tambahan',
      { formatVersion: 2, encVersion: 1, backupId: 'x', fieldBaru: { a: 1 } },
      'format',
    ],
    ['hanya formatVersion baru', { formatVersion: 2 }, 'format'],
    [
      'versi format baru dengan struktur kdf/wrap berbeda',
      { formatVersion: 3, encVersion: 1, kdf: 'bentuk lain', wrap: [], payload: null },
      'format',
    ],
    [
      'versi enkripsi baru dengan algoritma dan field berbeda',
      { formatVersion: 1, encVersion: 2, cipher: 'XChaCha20', kdf: { name: 'Argon2id' } },
      'encryption',
    ],
    ['versi format 0', { formatVersion: 0, encVersion: 1 }, 'format'],
    ['versi pecahan', { formatVersion: 1.5, encVersion: 1 }, 'format'],
  ])('%s: UnsupportedBackupVersionError', async (_name, header, kind) => {
    const { handle, file } = await setup()

    const error = await decryptBackup(withHeader(file, header), handle).catch((e: unknown) => e)

    expect(error).toBeInstanceOf(UnsupportedBackupVersionError)
    expect((error as UnsupportedBackupVersionError).kind).toBe(kind)
  })

  it('versi hilang atau bukan angka tetap header-invalid', async () => {
    const { handle, file } = await setup()

    for (const header of [
      { encVersion: 1 },
      { formatVersion: '2', encVersion: 1 },
      { formatVersion: 1, encVersion: null },
    ]) {
      await expect(decryptBackup(withHeader(file, header), handle)).rejects.toMatchObject({
        code: 'header-invalid',
      })
    }
  })

  it('versi sah dengan field tambahan tetap ditolak sebagai format (bukan versi)', async () => {
    const { handle, file } = await setup()
    const { header } = split(file)

    await expect(
      decryptBackup(withHeader(file, { ...header, fieldBaru: 1 }), handle),
    ).rejects.toMatchObject({ code: 'header-invalid' })
  })
})

describe('klasifikasi galat dekripsi (M2)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  const operation = () => new DOMException('gagal', 'OperationError')
  const NOT_AUTH: [string, () => unknown][] = [
    ['NotSupportedError', () => new DOMException('tidak didukung', 'NotSupportedError')],
    ['InvalidAccessError', () => new DOMException('akses', 'InvalidAccessError')],
    ['TypeError', () => new TypeError('tipe')],
    ['Error umum', () => new Error('lingkungan')],
  ]

  it.each(['unwrapKey', 'decrypt'] as const)(
    'OperationError pada %s adalah BackupDecryptError',
    async (method) => {
      const { handle, file } = await setup()
      vi.spyOn(crypto.subtle, method).mockRejectedValue(operation())

      await expect(decryptBackup(file, handle)).rejects.toBeInstanceOf(BackupDecryptError)
    },
  )

  it.each(
    NOT_AUTH.flatMap(([name, make]) => [
      ['unwrapKey', name, make] as const,
      ['decrypt', name, make] as const,
    ]),
  )(
    '%s dengan %s dilempar apa adanya, bukan pesan Recovery Key salah',
    async (method, _name, make) => {
      const { handle, file } = await setup()
      const failure = make()
      vi.spyOn(crypto.subtle, method).mockRejectedValue(failure)

      const error = await decryptBackup(file, handle).catch((e: unknown) => e)

      expect(error).toBe(failure)
      expect(error).not.toBeInstanceOf(BackupDecryptError)
    },
  )

  it('kegagalan deriveKey (bukan autentikasi) juga tidak menjadi BackupDecryptError', async () => {
    const { handle, file } = await setup()
    const failure = operation()
    vi.spyOn(crypto.subtle, 'deriveKey').mockRejectedValue(failure)

    const error = await decryptBackup(file, handle).catch((e: unknown) => e)

    expect(error).toBe(failure)
    expect(error).not.toBeInstanceOf(BackupDecryptError)
  })

  it('Web Crypto tidak tersedia: WebCryptoUnavailableError, bukan galat Recovery Key', async () => {
    const { handle, file, input } = await setup()
    const realRandom = crypto.getRandomValues.bind(crypto)
    vi.stubGlobal('crypto', { getRandomValues: realRandom })

    const decrypt = await decryptBackup(file, handle).catch((e: unknown) => e)
    const encrypt = await encryptBackup(input).catch((e: unknown) => e)

    for (const error of [decrypt, encrypt]) {
      expect(error).toBeInstanceOf(WebCryptoUnavailableError)
      expect(error).not.toBeInstanceOf(BackupDecryptError)
      expect((error as Error).message).not.toMatch(/Recovery Key/i)
    }
  })

  it('format dan versi tetap dibedakan dari kegagalan kripto', async () => {
    const { handle, file } = await setup()

    await expect(decryptBackup(file.slice(0, 5), handle)).rejects.toBeInstanceOf(BackupFormatError)
    await expect(
      decryptBackup(
        rebuild(file, (h) => {
          h.formatVersion = 2
        }),
        handle,
      ),
    ).rejects.toBeInstanceOf(UnsupportedBackupVersionError)
  })
})

describe('adapter Web Crypto: galat sinkron menjadi rejection (R6)', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('tanpa Web Crypto, fungsi yang mengembalikan Promise tidak melempar sinkron', async () => {
    vi.stubGlobal('crypto', undefined)
    const key = {} as CryptoKey
    const bytes = new Uint8Array(1)
    const calls = [
      () => importHkdfHandle(bytes),
      () => deriveKek(key, bytes, bytes),
      () => generateDek(),
      () => wrapDek(key, key, bytes, bytes),
      () => unwrapDek(bytes, key, bytes, bytes),
      () => decryptPayload(key, bytes, bytes, bytes),
    ]

    for (const call of calls) {
      let promise: Promise<unknown> | undefined
      expect(() => (promise = call())).not.toThrow()
      await expect(promise).rejects.toBeInstanceOf(WebCryptoUnavailableError)
    }
  })
})

describe('batas ukuran berkas 48.000.000 byte (M3)', () => {
  it('nilai batas', () => {
    expect(MAX_FILE_BYTES).toBe(48_000_000)
  })

  it('encodeEnvelope menghitung seluruh berkas: magic + panjang header + header + ciphertext', () => {
    const header = new Uint8Array(100)
    const fits = new Uint8Array(MAX_FILE_BYTES - 12 - header.length)

    expect(encodeEnvelope(header, fits).length).toBe(MAX_FILE_BYTES)
    expect(() => encodeEnvelope(header, new Uint8Array(fits.length + 1))).toThrow(
      expect.objectContaining({ code: 'too-large' }),
    )
  })

  it('tepat di batas lolos dan dapat dibuka; satu byte lebih ditolak SEBELUM enkripsi payload', async () => {
    const { handle, file: small, input } = await setup()
    const headerLength = split(small).headerBytes.length
    const maxPlaintext = MAX_FILE_BYTES - 12 - headerLength - 16

    const exact = await encryptBackup({ ...input, plaintext: new Uint8Array(maxPlaintext) })

    expect(exact.length).toBe(MAX_FILE_BYTES)
    expect((await decryptBackup(exact, handle)).plaintext.length).toBe(maxPlaintext)

    const encrypt = vi.spyOn(crypto.subtle, 'encrypt')
    await expect(
      encryptBackup({ ...input, plaintext: new Uint8Array(maxPlaintext + 1) }),
    ).rejects.toMatchObject({ code: 'too-large' })
    expect(encrypt).not.toHaveBeenCalled()
  })

  it('pre-check lama meloloskan payload MAX-17 yang gagal di encodeEnvelope; kini ditolak lebih dulu', async () => {
    const { input } = await setup()
    const encrypt = vi.spyOn(crypto.subtle, 'encrypt')

    await expect(
      encryptBackup({ ...input, plaintext: new Uint8Array(MAX_FILE_BYTES - 17) }),
    ).rejects.toMatchObject({ code: 'too-large' })
    expect(encrypt).not.toHaveBeenCalled()
  })

  it('berkas MAX + 1 byte ditolak oleh parser tanpa kripto', async () => {
    const { handle } = await makeHandle()
    const deriveKey = vi.spyOn(crypto.subtle, 'deriveKey')

    await expect(decryptBackup(new Uint8Array(MAX_FILE_BYTES + 1), handle)).rejects.toMatchObject({
      code: 'too-large',
    })
    expect(deriveKey).not.toHaveBeenCalled()
  })
})

describe('pemakaian operasi Web Crypto oleh encryptBackup dan decryptBackup (R7)', () => {
  const spy = () => ({
    deriveKey: vi.spyOn(crypto.subtle, 'deriveKey'),
    generateKey: vi.spyOn(crypto.subtle, 'generateKey'),
    wrapKey: vi.spyOn(crypto.subtle, 'wrapKey'),
    unwrapKey: vi.spyOn(crypto.subtle, 'unwrapKey'),
    encrypt: vi.spyOn(crypto.subtle, 'encrypt'),
    decrypt: vi.spyOn(crypto.subtle, 'decrypt'),
    exportKey: vi.spyOn(crypto.subtle, 'exportKey'),
  })
  const same = (value: unknown, expected: Uint8Array) =>
    bytesEqual(new Uint8Array(value as ArrayBuffer), expected)
  const wrapAadOf = (id: string, kid: string) =>
    new TextEncoder().encode(`NADI-wrap-v1|${id}|${kid}`)

  it('encryptBackup: parameter, extractability, usages, dan AAD sesuai desain', async () => {
    const calls = spy()
    const { handle, kid, backupId, file } = await setup()
    const { salt, wrapIv, payloadIv, headerBytes } = parseEnvelope(file)

    expect(calls.deriveKey).toHaveBeenCalledTimes(1)
    const [kdf, base, target, kekExtractable, kekUsages] = calls.deriveKey.mock.calls[0]
    expect(kdf).toMatchObject({ name: 'HKDF', hash: 'SHA-256' })
    expect(same((kdf as HkdfParams).salt, salt)).toBe(true)
    expect(same((kdf as HkdfParams).info, new TextEncoder().encode(kekInfo(kid)))).toBe(true)
    expect(base).toBe(handle)
    expect(target).toEqual({ name: 'AES-GCM', length: 256 })
    expect(kekExtractable).toBe(false)
    expect([...(kekUsages as string[])].sort()).toEqual(['unwrapKey', 'wrapKey'])

    expect(calls.generateKey).toHaveBeenCalledTimes(1)
    expect(calls.generateKey.mock.calls[0]).toEqual([
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt'],
    ])

    expect(calls.wrapKey).toHaveBeenCalledTimes(1)
    const [format, wrappedKey, wrappingKey, wrapAlgo] = calls.wrapKey.mock.calls[0]
    expect(format).toBe('raw')
    expect(wrappedKey).toBe(await calls.generateKey.mock.results[0].value)
    expect(wrappingKey).toBe(await calls.deriveKey.mock.results[0].value)
    expect((wrappedKey as CryptoKey).extractable).toBe(true)
    expect([...(wrappedKey as CryptoKey).usages]).toEqual(['encrypt'])
    expect((wrappingKey as CryptoKey).extractable).toBe(false)
    expect(wrapAlgo).toMatchObject({ name: 'AES-GCM', tagLength: 128 })
    expect(same((wrapAlgo as AesGcmParams).iv, wrapIv)).toBe(true)
    expect(same((wrapAlgo as AesGcmParams).additionalData, wrapAadOf(backupId, kid))).toBe(true)

    // Payload: DEK yang sama, AAD = byte header persis seperti tertulis di berkas.
    const payloadEncrypts = calls.encrypt.mock.calls.filter(([, key]) => key === wrappedKey)
    expect(payloadEncrypts).toHaveLength(1)
    const algo = payloadEncrypts[0][0] as AesGcmParams
    expect(algo).toMatchObject({ name: 'AES-GCM', tagLength: 128 })
    expect(same(algo.iv, payloadIv)).toBe(true)
    expect(same(algo.additionalData, headerBytes)).toBe(true)

    // Tidak pernah mengekspor kunci dan tidak ada operasi dekripsi saat backup.
    expect(calls.exportKey).not.toHaveBeenCalled()
    expect(calls.unwrapKey).not.toHaveBeenCalled()
    expect(calls.decrypt).not.toHaveBeenCalled()
  })

  it('decryptBackup: KEK dan DEK non-extractable, DEK hanya decrypt, tanpa generate/ekspor', async () => {
    const { handle, kid, backupId, file } = await setup()
    const calls = spy()
    const { salt, wrapIv, wrappedDek, payloadIv, headerBytes } = parseEnvelope(file)

    await decryptBackup(file, handle)

    expect(calls.deriveKey).toHaveBeenCalledTimes(1)
    const [kdf, base, target, kekExtractable, kekUsages] = calls.deriveKey.mock.calls[0]
    expect(same((kdf as HkdfParams).salt, salt)).toBe(true)
    expect(base).toBe(handle)
    expect(target).toEqual({ name: 'AES-GCM', length: 256 })
    expect(kekExtractable).toBe(false)
    expect([...(kekUsages as string[])].sort()).toEqual(['unwrapKey', 'wrapKey'])

    expect(calls.unwrapKey).toHaveBeenCalledTimes(1)
    const [format, wrapped, kek, wrapAlgo, keyAlgo, extractable, usages] =
      calls.unwrapKey.mock.calls[0]
    expect(format).toBe('raw')
    expect(same(wrapped, wrappedDek)).toBe(true)
    expect(kek).toBe(await calls.deriveKey.mock.results[0].value)
    expect(same((wrapAlgo as AesGcmParams).iv, wrapIv)).toBe(true)
    expect(same((wrapAlgo as AesGcmParams).additionalData, wrapAadOf(backupId, kid))).toBe(true)
    expect(keyAlgo).toEqual({ name: 'AES-GCM', length: 256 })
    expect(extractable).toBe(false)
    expect(usages).toEqual(['decrypt'])

    expect(calls.decrypt).toHaveBeenCalledTimes(1)
    const [algo, dek] = calls.decrypt.mock.calls[0]
    expect(dek).toBe(await calls.unwrapKey.mock.results[0].value)
    expect((dek as CryptoKey).extractable).toBe(false)
    expect([...(dek as CryptoKey).usages]).toEqual(['decrypt'])
    expect(same((algo as AesGcmParams).iv, payloadIv)).toBe(true)
    expect(same((algo as AesGcmParams).additionalData, headerBytes)).toBe(true)

    expect(calls.generateKey).not.toHaveBeenCalled()
    expect(calls.wrapKey).not.toHaveBeenCalled()
    expect(calls.encrypt).not.toHaveBeenCalled()
    expect(calls.exportKey).not.toHaveBeenCalled()
  })
})

describe('BackupKey: handle dan kid terikat (R1)', () => {
  it('encrypt dengan { ...key } lalu decrypt dengan BackupKey maupun CryptoKey', async () => {
    const key = await createBackupKey(testKeyBytes())
    const { input } = await setup()
    const file = await encryptBackup({ ...input, ...key })

    expect(parseEnvelope(file).header.kid).toBe(key.kid)
    expect(bytesEqual((await decryptBackup(file, key)).plaintext, PLAINTEXT)).toBe(true)
    expect(bytesEqual((await decryptBackup(file, key.handle)).plaintext, PLAINTEXT)).toBe(true)
  })

  it('BackupKey dengan kid lain ditolak sebelum kripto apa pun (kunci jelas bukan milik backup ini)', async () => {
    const key = await createBackupKey(testKeyBytes())
    const other = await createBackupKey(testKeyBytes())
    const { input } = await setup()
    const file = await encryptBackup({ ...input, ...key })
    const deriveKey = vi.spyOn(crypto.subtle, 'deriveKey')

    await expect(decryptBackup(file, other)).rejects.toBeInstanceOf(BackupDecryptError)
    expect(deriveKey).not.toHaveBeenCalled()
  })

  it('BackupKey dengan handle bukan HKDF ditolak sebagai TypeError', async () => {
    const aes = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, [
      'encrypt',
    ])
    const { file } = await setup()

    await expect(decryptBackup(file, { handle: aes, kid: '0123456789abcdef' })).rejects.toThrow(
      TypeError,
    )
  })
})
