import { afterEach, describe, expect, it } from 'vitest'

import { bytesEqual, webPinHasher } from '@/core/platform/crypto/pinHasher'
import { closeTestDatabases, openTestDatabase } from '@/test/testDatabase'

import { createFinanceServices } from '.'
import { PinAlreadySetError, PinNotSetError } from './errors'
import { LOCKOUT_STEPS_MS, MAX_FREE_ATTEMPTS, PIN_ITERATIONS } from './securityService'

const ITERATIONS = 1_000
const PIN = '482915'
const WRONG = '730268'

afterEach(async () => {
  await closeTestDatabases()
})

function setup() {
  let current = new Date(2026, 0, 15, 10, 0, 0)
  const db = openTestDatabase()
  const make = () =>
    createFinanceServices(db, { now: () => new Date(current), pinIterations: ITERATIONS }).security
  return {
    db,
    security: make(),
    /** Layanan baru di database yang sama: meniru aplikasi dibuka ulang. */
    reopen: make,
    now: () => new Date(current),
    advance: (ms: number) => {
      current = new Date(current.getTime() + ms)
    },
  }
}

const stored = (db: ReturnType<typeof setup>['db']) => db.security_credentials.get('pin')

const hex = (bytes: Uint8Array) =>
  [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

describe('pinHasher (Web Crypto)', () => {
  // RFC 7914 Bagian 11, "Test Vectors for PBKDF2 with HMAC-SHA-256" (RFC 7914 mendefinisikan
  // scrypt, tetapi Bagian 11-nya memuat vektor PBKDF2-HMAC-SHA-256). RFC memberi 64 byte; di sini
  // dibandingkan 32 byte pertama karena hasher menurunkan 256 bit (blok pertama PBKDF2 sama
  // untuk dkLen 32 maupun 64).
  it.each([
    ['passwd', 'salt', 1, '55ac046e56e3089fec1691c22544b605f94185216dde0465e68b9d57c20dacbc'],
    [
      'Password',
      'NaCl',
      80_000,
      '4ddcd8f60b98be21830cee5ef22701f9641a4418d04c0414aeff08876b34ab56',
    ],
  ])(
    'cocok dengan vektor RFC 7914 bagian 11: %s / %s / %i',
    async (password, salt, iterations, expected) => {
      const derived = await webPinHasher.derive(
        password,
        new TextEncoder().encode(salt),
        iterations,
      )

      expect(hex(derived)).toBe(expected)
    },
  )

  // Vektor PBKDF2-HMAC-SHA-256 yang banyak dipublikasikan (BUKAN dari RFC 7914; sumber kedua
  // untuk iterasi kecil), dkLen 32.
  it.each([
    [1, '120fb6cffcf8b32c43e7225256c4f837a86548c92ccc35480805987cb70be17b'],
    [2, 'ae4d0c95af6b46d32d0adff928f06dd02a303f8ef3c251dfd6e2d85a95474c43'],
    [4096, 'c5e478d59288c841aa530db6845c4c8d962893a001ce4e11a4963873aa98134a'],
  ])('cocok dengan vektor password/salt dengan %i iterasi', async (iterations, expected) => {
    const derived = await webPinHasher.derive(
      'password',
      new TextEncoder().encode('salt'),
      iterations,
    )

    expect(hex(derived)).toBe(expected)
  })

  it('salt acak 16 byte dan berbeda setiap kali', () => {
    const a = webPinHasher.randomSalt()
    const b = webPinHasher.randomSalt()

    expect(a).toHaveLength(16)
    expect(bytesEqual(a, b)).toBe(false)
  })

  it('bytesEqual membedakan panjang dan isi', () => {
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2]))).toBe(true)
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 3]))).toBe(false)
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1]))).toBe(false)
  })
})

describe('SecurityService — menyimpan PIN', () => {
  it('belum ada PIN: status nonaktif', async () => {
    const { security } = setup()

    expect(await security.getStatus()).toEqual({ pinEnabled: false })
  })

  it('hanya menyimpan hash dan salt, tidak pernah PIN-nya', async () => {
    const { db, security } = setup()

    await security.setupPin(PIN)
    const credential = (await stored(db))!

    expect(credential).toMatchObject({
      algorithm: 'PBKDF2-SHA256',
      iterations: ITERATIONS,
      failedAttempts: 0,
    })
    expect(credential.hash).toHaveLength(32)
    expect(credential.salt).toHaveLength(16)
    expect(JSON.stringify(credential)).not.toContain(PIN)
    expect(new TextDecoder().decode(credential.hash)).not.toContain(PIN)
    const expected = await webPinHasher.derive(PIN, credential.salt, ITERATIONS)
    expect(bytesEqual(credential.hash, expected)).toBe(true)
    expect(await security.getStatus()).toEqual({ pinEnabled: true })
  })

  it('PIN yang sama menghasilkan salt dan hash berbeda pada pengaturan berbeda', async () => {
    const first = setup()
    const second = setup()
    await first.security.setupPin(PIN)
    await second.security.setupPin(PIN)

    const a = (await stored(first.db))!
    const b = (await stored(second.db))!

    expect(bytesEqual(a.salt, b.salt)).toBe(false)
    expect(bytesEqual(a.hash, b.hash)).toBe(false)
  })

  it('produksi memakai 600.000 putaran (nilai default)', () => {
    expect(PIN_ITERATIONS).toBe(600_000)
  })

  it.each(['', '12345', '1234567', 'abcdef', '12 456', '１２３４５６', '12345a'])(
    'menolak PIN yang bukan 6 digit angka: "%s"',
    async (pin) => {
      const { db, security } = setup()

      await expect(security.setupPin(pin)).rejects.toMatchObject({
        name: 'ValidationError',
        field: 'pin',
      })
      expect(await stored(db)).toBeUndefined()
    },
  )

  it.each(['000000', '111111', '123456', '654321', '121212', '123123'])(
    'menolak PIN lemah saat aktivasi: %s',
    async (pin) => {
      const { db, security } = setup()

      await expect(security.setupPin(pin)).rejects.toMatchObject({
        name: 'ValidationError',
        field: 'pin',
        message: expect.stringContaining('terlalu mudah ditebak'),
      })
      expect(await stored(db)).toBeUndefined()
    },
  )

  it('menolak mengatur PIN dua kali', async () => {
    const { security } = setup()
    await security.setupPin(PIN)

    await expect(security.setupPin('370518')).rejects.toBeInstanceOf(PinAlreadySetError)
    expect(await security.verifyPin(PIN)).toEqual({ ok: true })
  })
})

describe('SecurityService — verifikasi dan pembatasan percobaan', () => {
  it('PIN benar lolos; PIN salah ditolak dengan sisa percobaan', async () => {
    const { security } = setup()
    await security.setupPin(PIN)

    expect(await security.verifyPin(PIN)).toEqual({ ok: true })
    expect(await security.verifyPin(WRONG)).toEqual({
      ok: false,
      reason: 'wrong',
      attemptsLeft: MAX_FREE_ATTEMPTS - 1,
    })
  })

  it('verifikasi tanpa PIN ditolak, dan format salah tidak dihitung sebagai percobaan', async () => {
    const { db, security } = setup()
    await expect(security.verifyPin(PIN)).rejects.toBeInstanceOf(PinNotSetError)

    await security.setupPin(PIN)
    await expect(security.verifyPin('12')).rejects.toMatchObject({ field: 'pin' })
    expect((await stored(db))!.failedAttempts).toBe(0)
  })

  it('kunci setelah 5 percobaan gagal dan PIN benar pun ditolak selama kunci', async () => {
    const { security } = setup()
    await security.setupPin(PIN)

    for (let i = 1; i < MAX_FREE_ATTEMPTS; i += 1) {
      expect(await security.verifyPin(WRONG)).toMatchObject({ reason: 'wrong' })
    }
    const fifth = await security.verifyPin(WRONG)

    expect(fifth).toMatchObject({ ok: false, reason: 'locked' })
    expect(await security.verifyPin(PIN)).toMatchObject({ ok: false, reason: 'locked' })
    expect((await security.getStatus()).lockedUntil).toBeInstanceOf(Date)
  })

  it('kunci bertahap 30 dtk, 1, 5, 15, 60 menit; selama kunci PIN tidak diperiksa', async () => {
    const { security, now, advance } = setup()
    await security.setupPin(PIN)
    for (let i = 0; i < MAX_FREE_ATTEMPTS - 1; i += 1) await security.verifyPin(WRONG)

    for (const step of LOCKOUT_STEPS_MS) {
      const locked = (await security.verifyPin(WRONG)) as { lockedUntil: Date }
      expect(locked.lockedUntil.getTime() - now().getTime()).toBe(step)

      // Sampai kunci berakhir, bahkan PIN benar tidak diperiksa.
      advance(step - 1)
      expect(await security.verifyPin(PIN)).toMatchObject({ reason: 'locked' })
      advance(1)
    }
  })

  it('setelah tangga habis, kunci tetap 1 jam dan PIN benar lolos setelah kunci berakhir', async () => {
    const { security, now, advance } = setup()
    await security.setupPin(PIN)
    const last = LOCKOUT_STEPS_MS[LOCKOUT_STEPS_MS.length - 1]
    for (let i = 0; i < MAX_FREE_ATTEMPTS - 1; i += LOCKOUT_STEPS_MS.length) {
      await security.verifyPin(WRONG)
    }
    for (let i = 0; i < LOCKOUT_STEPS_MS.length + 2; i += 1) {
      const result = await security.verifyPin(WRONG)
      if ('lockedUntil' in result) advance(result.lockedUntil.getTime() - now().getTime())
    }

    const again = (await security.verifyPin(WRONG)) as { lockedUntil: Date }

    expect(again.lockedUntil.getTime() - now().getTime()).toBe(last)
    advance(last)
    expect(await security.verifyPin(PIN)).toEqual({ ok: true })
    expect(await security.getStatus()).toEqual({ pinEnabled: true })
  })

  it('PIN benar mengatur ulang penghitung percobaan', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)
    await security.verifyPin(WRONG)
    await security.verifyPin(WRONG)
    expect((await stored(db))!.failedAttempts).toBe(2)

    await security.verifyPin(PIN)

    expect((await stored(db))!.failedAttempts).toBe(0)
    expect(await security.verifyPin(WRONG)).toMatchObject({ attemptsLeft: MAX_FREE_ATTEMPTS - 1 })
  })

  it('penghitung dan kunci tetap berlaku setelah aplikasi dibuka ulang', async () => {
    const { security, reopen } = setup()
    await security.setupPin(PIN)
    for (let i = 0; i < MAX_FREE_ATTEMPTS; i += 1) await security.verifyPin(WRONG)

    const reopened = reopen()

    expect((await reopened.getStatus()).lockedUntil).toBeInstanceOf(Date)
    expect(await reopened.verifyPin(PIN)).toMatchObject({ reason: 'locked' })
  })

  it('percobaan serentak semuanya dihitung (tidak ada celah balapan)', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    await Promise.all([
      security.verifyPin(WRONG),
      security.verifyPin(WRONG),
      security.verifyPin(WRONG),
    ])

    expect((await stored(db))!.failedAttempts).toBe(3)
  })

  it('percobaan yang dihitung sebelum pemeriksaan: kegagalan di tengah tetap meninggalkan jejak', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    // Pemeriksaan hash mati di tengah jalan (mis. aplikasi ditutup): percobaan sudah tercatat.
    const failing = createFinanceServices(db, {
      pinIterations: ITERATIONS,
      pinHasher: {
        randomSalt: webPinHasher.randomSalt,
        derive: () => Promise.reject(new Error('mati di tengah')),
      },
    }).security
    await expect(failing.verifyPin(PIN)).rejects.toThrow('mati di tengah')

    expect((await stored(db))!.failedAttempts).toBe(1)
  })
})

describe('SecurityService — ubah dan nonaktifkan PIN', () => {
  it('mengganti PIN: PIN lama tidak lagi berlaku dan salt baru dipakai', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)
    const before = (await stored(db))!

    expect(await security.changePin(PIN, '590314')).toEqual({ ok: true })

    const after = (await stored(db))!
    expect(bytesEqual(before.salt, after.salt)).toBe(false)
    expect(await security.verifyPin(PIN)).toMatchObject({ ok: false })
    expect(await security.verifyPin('590314')).toEqual({ ok: true })
  })

  it('mengganti PIN dengan PIN lama salah ditolak, dihitung, dan PIN tidak berubah', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    const outcome = await security.changePin(WRONG, '590314')

    expect(outcome).toMatchObject({ ok: false, reason: 'wrong' })
    expect((await stored(db))!.failedAttempts).toBe(1)
    expect(await security.verifyPin(PIN)).toEqual({ ok: true })
  })

  it('PIN baru yang lemah ditolak saat ganti PIN, tanpa menghitung percobaan dan tanpa mengubah PIN', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    for (const weak of ['000000', '123456', '654321']) {
      await expect(security.changePin(PIN, weak)).rejects.toMatchObject({
        field: 'newPin',
        message: expect.stringContaining('terlalu mudah ditebak'),
      })
    }

    expect((await stored(db))!.failedAttempts).toBe(0)
    expect(await security.verifyPin(PIN)).toEqual({ ok: true })
  })

  it('PIN baru yang formatnya salah ditolak tanpa menghitung percobaan', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    await expect(security.changePin(PIN, '12')).rejects.toMatchObject({ field: 'newPin' })
    expect((await stored(db))!.failedAttempts).toBe(0)
  })

  it('menonaktifkan PIN butuh PIN benar dan menghapus kredensial', async () => {
    const { db, security } = setup()
    await security.setupPin(PIN)

    expect(await security.disablePin(WRONG)).toMatchObject({ ok: false })
    expect(await stored(db)).toBeDefined()

    expect(await security.disablePin(PIN)).toEqual({ ok: true })
    expect(await stored(db)).toBeUndefined()
    expect(await security.getStatus()).toEqual({ pinEnabled: false })
  })

  it('dikunci: mengganti dan menonaktifkan PIN juga ditolak', async () => {
    const { security } = setup()
    await security.setupPin(PIN)
    for (let i = 0; i < MAX_FREE_ATTEMPTS; i += 1) await security.verifyPin(WRONG)

    expect(await security.changePin(PIN, '590314')).toMatchObject({ reason: 'locked' })
    expect(await security.disablePin(PIN)).toMatchObject({ reason: 'locked' })
    expect((await security.getStatus()).pinEnabled).toBe(true)
  })
})
