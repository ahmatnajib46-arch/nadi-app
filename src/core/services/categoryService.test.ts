import { afterEach, describe, expect, it } from 'vitest'

import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

afterEach(async () => {
  await closeTestDatabases()
})

describe('CategoryService', () => {
  it('mengembalikan semua kategori aktif, terurut nama', async () => {
    const { services } = createFinanceTestContext()

    const all = await services.categories.listCategories()

    expect(all).toHaveLength(14)
    const names = all.map((category) => category.name)
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, 'id')))
  })

  it('menyaring berdasarkan tipe transaksi', async () => {
    const { services } = createFinanceTestContext()

    const income = await services.categories.listCategories({ type: 'income' })
    const expense = await services.categories.listCategories({ type: 'expense' })

    expect(income).toHaveLength(6)
    expect(expense).toHaveLength(8)
    expect(income.every((category) => category.type === 'income')).toBe(true)
    expect(expense.every((category) => category.type === 'expense')).toBe(true)
  })

  it('menyembunyikan kategori tidak aktif kecuali diminta (untuk riwayat)', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')
    await db.categories.update(food.id, { isActive: false })

    const active = await services.categories.listCategories({ type: 'expense' })
    const withInactive = await services.categories.listCategories({
      type: 'expense',
      includeInactive: true,
    })

    expect(active.map((category) => category.id)).not.toContain(food.id)
    expect(withInactive.map((category) => category.id)).toContain(food.id)
    expect(withInactive).toHaveLength(8)
  })
})
