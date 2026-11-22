import { afterEach, describe, expect, it, vi } from 'vitest'

import { generateId } from './id'

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('generateId', () => {
  it('menghasilkan UUID v4 yang valid dan unik (jalur crypto.randomUUID)', () => {
    const ids = Array.from({ length: 200 }, () => generateId())

    expect(ids.every((id) => UUID_V4.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('memakai crypto.randomUUID jika tersedia', () => {
    const randomUUID = vi.fn(() => '11111111-1111-4111-8111-111111111111' as const)

    const id = generateId({ randomUUID, getRandomValues: crypto.getRandomValues.bind(crypto) })

    expect(id).toBe('11111111-1111-4111-8111-111111111111')
    expect(randomUUID).toHaveBeenCalledOnce()
  })

  it('fallback getRandomValues menghasilkan UUID v4 valid dan unik pada konteks non-secure', () => {
    // Konteks non-secure: getRandomValues ada, randomUUID tidak.
    const source = { getRandomValues: crypto.getRandomValues.bind(crypto) }
    const ids = Array.from({ length: 500 }, () => generateId(source))

    expect(ids.every((id) => UUID_V4.test(id))).toBe(true)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('fallback menetapkan bit versi dan varian pada byte yang benar', () => {
    const allOnes = {
      getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
        ;(array as unknown as Uint8Array).fill(0xff)
        return array
      },
    }
    const allZeros = {
      getRandomValues: <T extends ArrayBufferView | null>(array: T): T => {
        ;(array as unknown as Uint8Array).fill(0x00)
        return array
      },
    }

    expect(generateId(allOnes)).toBe('ffffffff-ffff-4fff-bfff-ffffffffffff')
    expect(generateId(allZeros)).toBe('00000000-0000-4000-8000-000000000000')
  })

  it('memakai global crypto non-secure (tanpa randomUUID) saat dipanggil tanpa argumen', () => {
    vi.stubGlobal('crypto', { getRandomValues: crypto.getRandomValues.bind(crypto) })

    expect(generateId()).toMatch(UUID_V4)
  })

  it('melempar error, bukan memakai Math.random, jika tidak ada sumber acak kriptografis', () => {
    const mathRandom = vi.spyOn(Math, 'random')

    expect(() => generateId({} as never)).toThrow(/acak kriptografis/)
    vi.stubGlobal('crypto', undefined)
    expect(() => generateId()).toThrow(/acak kriptografis/)
    expect(mathRandom).not.toHaveBeenCalled()
  })
})
