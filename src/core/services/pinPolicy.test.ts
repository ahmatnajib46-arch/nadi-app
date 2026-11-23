import { describe, expect, it } from 'vitest'

import { isWeakPin } from './pinPolicy'

describe('isWeakPin', () => {
  it.each([
    '000000',
    '111111',
    '999999',
    '123456',
    '654321',
    '012345',
    '234567',
    '456789',
    '987654',
    '543210',
    '121212',
    '909090',
    '123123',
    '112112',
  ])('menolak PIN lemah %s', (pin) => {
    expect(isWeakPin(pin)).toBe(true)
  })

  it.each([
    '482915',
    '590314',
    '246810',
    '135791',
    '567890',
    '123321',
    '112233',
    '121213',
    '123124',
  ])('menerima PIN yang bukan pola sederhana %s', (pin) => {
    expect(isWeakPin(pin)).toBe(false)
  })
})
