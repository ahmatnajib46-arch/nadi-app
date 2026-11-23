import { bytesEqual, type PinHasher } from '@/core/platform/crypto/pinHasher'
import type { SecurityRepository } from '@/core/repositories/securityRepository'
import { PIN_CREDENTIAL_ID, type PinCredential } from '@/types/security'

import { isWeakPin, WEAK_PIN_MESSAGE } from './pinPolicy'
import { PinAlreadySetError, PinNotSetError, ValidationError } from './errors'
import type { ServiceOptions, TransactionRunner } from './types'

export const PIN_LENGTH = 6
/**
 * 600.000 putaran PBKDF2-HMAC-SHA-256 (rekomendasi OWASP). Ruang PIN 6 digit hanya 10^6
 * kemungkinan, jadi hash tidak menahan serangan offline oleh pihak yang dapat membaca
 * IndexedDB (Blueprint 9.3); pertahanan utamanya adalah batas percobaan di bawah.
 */
export const PIN_ITERATIONS = 600_000
/** Percobaan gagal berturut-turut yang diizinkan sebelum kunci pertama. */
export const MAX_FREE_ATTEMPTS = 5
/** Lama kunci: percobaan gagal ke-5, ke-6, ke-7, ke-8, dan seterusnya (tetap di nilai terakhir). */
export const LOCKOUT_STEPS_MS = [30_000, 60_000, 300_000, 900_000, 3_600_000] as const
/** Aplikasi terkunci setelah selama ini di latar belakang (PRD 9.4). */
export const AUTO_LOCK_MS = 60_000

export type SecurityStatus = {
  pinEnabled: boolean
  /** Terisi hanya bila PIN sedang dikunci karena terlalu banyak percobaan gagal. */
  lockedUntil?: Date
}

export type VerifyOutcome =
  | { ok: true }
  /** Salah; `attemptsLeft` percobaan lagi sebelum dikunci. */
  | { ok: false; reason: 'wrong'; attemptsLeft: number }
  | { ok: false; reason: 'locked'; lockedUntil: Date }

type Dependencies = {
  security: SecurityRepository
  hasher: PinHasher
  runInTransaction: TransactionRunner
  /** Putaran PBKDF2 untuk PIN baru; hanya diubah pada pengujian. */
  iterations?: number
} & ServiceOptions

function assertPin(value: unknown, field = 'pin'): string {
  if (typeof value !== 'string' || !/^\d{6}$/.test(value)) {
    throw new ValidationError(`PIN harus berupa ${PIN_LENGTH} digit angka.`, field)
  }
  return value
}

/** Format 6 digit dan bukan PIN lemah; dipakai hanya untuk PIN yang akan DISIMPAN. */
function assertStrongPin(value: unknown, field = 'pin'): string {
  const pin = assertPin(value, field)
  if (isWeakPin(pin)) throw new ValidationError(WEAK_PIN_MESSAGE, field)
  return pin
}

function lockoutFor(failedAttempts: number): number {
  const step = Math.min(failedAttempts - MAX_FREE_ATTEMPTS, LOCKOUT_STEPS_MS.length - 1)
  return LOCKOUT_STEPS_MS[step]
}

/**
 * PIN dan penguncian aplikasi (Blueprint 5: SecurityService). Melindungi akses lewat
 * antarmuka saja; tidak mengenkripsi data IndexedDB.
 */
export class SecurityService {
  private readonly security: SecurityRepository
  private readonly hasher: PinHasher
  private readonly runInTransaction: TransactionRunner
  private readonly iterations: number
  private readonly now: () => Date

  constructor(deps: Dependencies) {
    this.security = deps.security
    this.hasher = deps.hasher
    this.runInTransaction = deps.runInTransaction
    this.iterations = deps.iterations ?? PIN_ITERATIONS
    this.now = deps.now ?? (() => new Date())
  }

  async getStatus(): Promise<SecurityStatus> {
    const credential = await this.security.getPin()
    if (!credential) return { pinEnabled: false }

    const locked = credential.lockedUntil && credential.lockedUntil.getTime() > this.now().getTime()
    return { pinEnabled: true, ...(locked ? { lockedUntil: credential.lockedUntil } : {}) }
  }

  /** Mengaktifkan PIN (6 digit, bukan PIN lemah). @throws PinAlreadySetError bila PIN sudah aktif. */
  async setupPin(pin: string): Promise<void> {
    assertStrongPin(pin)
    const credential = await this.createCredential(pin)

    await this.runInTransaction(async () => {
      if (await this.security.getPin()) throw new PinAlreadySetError()
      await this.security.savePin(credential)
    })
  }

  /**
   * Memeriksa PIN dengan pembatasan percobaan. Percobaan DIHITUNG LEBIH DULU (sebelum hash
   * diperiksa) dan baru dibatalkan bila benar, sehingga menutup aplikasi di tengah
   * pemeriksaan atau mengirim banyak percobaan serentak tidak menghindari batas.
   * @throws PinNotSetError bila PIN belum diatur.
   */
  async verifyPin(pin: string): Promise<VerifyOutcome> {
    assertPin(pin)
    const now = this.now()

    const reserved = await this.runInTransaction(async () => {
      const credential = await this.security.getPin()
      if (!credential) throw new PinNotSetError()
      const lockedUntil = credential.lockedUntil
      if (lockedUntil && lockedUntil.getTime() > now.getTime())
        return { kind: 'locked' as const, until: lockedUntil }

      const failedAttempts = credential.failedAttempts + 1
      await this.security.savePin({
        ...credential,
        failedAttempts,
        lockedUntil: undefined,
        updatedAt: now,
      })
      return { kind: 'reserved' as const, credential, failedAttempts }
    })
    if (reserved.kind === 'locked')
      return { ok: false, reason: 'locked', lockedUntil: reserved.until }

    const { credential, failedAttempts } = reserved
    const derived = await this.hasher.derive(pin, credential.salt, credential.iterations)

    if (bytesEqual(derived, credential.hash)) {
      await this.runInTransaction(async () => {
        const current = await this.security.getPin()
        if (current) {
          await this.security.savePin({
            ...current,
            failedAttempts: 0,
            lockedUntil: undefined,
            updatedAt: now,
          })
        }
      })
      return { ok: true }
    }

    if (failedAttempts < MAX_FREE_ATTEMPTS) {
      return { ok: false, reason: 'wrong', attemptsLeft: MAX_FREE_ATTEMPTS - failedAttempts }
    }

    const lockedUntil = new Date(now.getTime() + lockoutFor(failedAttempts))
    await this.runInTransaction(async () => {
      const current = await this.security.getPin()
      if (current) await this.security.savePin({ ...current, lockedUntil, updatedAt: now })
    })
    return { ok: false, reason: 'locked', lockedUntil }
  }

  /** Mengganti PIN; PIN lama wajib benar dan ikut dibatasi percobaannya. */
  async changePin(currentPin: string, newPin: string): Promise<VerifyOutcome> {
    assertPin(currentPin, 'currentPin')
    // Sebelum PIN lama diperiksa agar PIN baru yang lemah tidak menghabiskan percobaan.
    assertStrongPin(newPin, 'newPin')

    const outcome = await this.verifyPin(currentPin)
    if (!outcome.ok) return outcome

    const credential = await this.createCredential(newPin)
    await this.runInTransaction(async () => {
      if (!(await this.security.getPin())) throw new PinNotSetError()
      await this.security.savePin(credential)
    })
    return { ok: true }
  }

  /** Menonaktifkan PIN; PIN saat ini wajib benar dan ikut dibatasi percobaannya. */
  async disablePin(currentPin: string): Promise<VerifyOutcome> {
    const outcome = await this.verifyPin(currentPin)
    if (outcome.ok) await this.security.deletePin()
    return outcome
  }

  private async createCredential(pin: string): Promise<PinCredential> {
    const salt = this.hasher.randomSalt()
    const now = this.now()
    return {
      id: PIN_CREDENTIAL_ID,
      algorithm: 'PBKDF2-SHA256',
      iterations: this.iterations,
      salt,
      hash: await this.hasher.derive(pin, salt, this.iterations),
      failedAttempts: 0,
      createdAt: now,
      updatedAt: now,
    }
  }
}
