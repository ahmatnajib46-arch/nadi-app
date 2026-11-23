import { afterEach, describe, expect, it } from 'vitest'

import {
  closeTestDatabases,
  createFinanceTestContext,
  findCategory,
  seedFinancialProfile,
} from '@/test/testDatabase'

import { CATEGORY_NAME_MAX_LENGTH } from './categoryService'
import { RecordNotFoundError } from './errors'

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

describe('CategoryService — membuat kategori', () => {
  it('membuat kategori aktif non-bawaan dengan nama yang dirapikan dan ikon default', async () => {
    const { services } = createFinanceTestContext()

    const created = await services.categories.createCategory({ name: '  Hobi  ', type: 'expense' })

    expect(created).toMatchObject({
      name: 'Hobi',
      type: 'expense',
      icon: 'circle-ellipsis',
      isDefault: false,
      isActive: true,
    })
    const stored = await services.categories.listCategories({ type: 'expense' })
    expect(stored.map((category) => category.id)).toContain(created.id)
  })

  it('menolak nama kosong, spasi saja, dan terlalu panjang', async () => {
    const { services } = createFinanceTestContext()

    for (const name of ['', '   ', 'x'.repeat(CATEGORY_NAME_MAX_LENGTH + 1)]) {
      await expect(
        services.categories.createCategory({ name, type: 'expense' }),
      ).rejects.toMatchObject({
        name: 'ValidationError',
        field: 'categoryName',
      })
    }
  })

  it('menolak jenis tidak valid dan ikon kosong', async () => {
    const { services } = createFinanceTestContext()

    await expect(
      services.categories.createCategory({ name: 'Baru', type: 'lain' as 'income' }),
    ).rejects.toMatchObject({ field: 'type' })
    await expect(
      services.categories.createCategory({ name: 'Baru', type: 'income', icon: '  ' }),
    ).rejects.toMatchObject({ field: 'icon' })
  })

  it('menolak nama kembar pada jenis yang sama tanpa membedakan huruf besar/kecil', async () => {
    const { services } = createFinanceTestContext()

    await expect(
      services.categories.createCategory({ name: 'makanan', type: 'expense' }),
    ).rejects.toMatchObject({ field: 'categoryName' })
    expect(await services.categories.listCategories({ type: 'expense' })).toHaveLength(8)
  })

  it('menolak nama kembar dengan kategori nonaktif', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')
    await services.categories.setCategoryActive(food.id, false)

    await expect(
      services.categories.createCategory({ name: 'Makanan', type: 'expense' }),
    ).rejects.toMatchObject({ field: 'categoryName' })
  })

  it('mengizinkan nama yang sama pada jenis berbeda', async () => {
    const { services } = createFinanceTestContext()

    const created = await services.categories.createCategory({ name: 'Makanan', type: 'income' })

    expect(created.type).toBe('income')
  })
})

describe('CategoryService — mengubah kategori', () => {
  it('mengubah nama dan ikon, memperbarui updatedAt, dan tidak mengubah jenis maupun status bawaan', async () => {
    const { db, services, setNow } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')
    setNow(new Date(2026, 1, 1))

    const updated = await services.categories.updateCategory(food.id, {
      name: ' Makan & Minum ',
      icon: 'utensils',
    })

    expect(updated).toMatchObject({
      id: food.id,
      name: 'Makan & Minum',
      icon: 'utensils',
      type: 'expense',
      isDefault: true,
    })
    expect(updated.updatedAt).toEqual(new Date(2026, 1, 1))
    expect(updated.createdAt).toEqual(food.createdAt)
  })

  it('tanpa perubahan nyata tidak menulis apa pun (updatedAt tetap)', async () => {
    const { db, services, setNow } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')
    setNow(new Date(2026, 1, 1))

    const result = await services.categories.updateCategory(food.id, { name: 'Makanan' })

    expect(result.updatedAt).toEqual(food.updatedAt)
  })

  it('boleh mengganti huruf besar/kecil nama sendiri', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')

    const result = await services.categories.updateCategory(food.id, { name: 'MAKANAN' })

    expect(result.name).toBe('MAKANAN')
  })

  it('menolak nama kosong atau kembar dengan kategori lain pada jenis yang sama', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')

    await expect(services.categories.updateCategory(food.id, { name: ' ' })).rejects.toMatchObject({
      field: 'categoryName',
    })
    await expect(
      services.categories.updateCategory(food.id, { name: 'transportasi' }),
    ).rejects.toMatchObject({ field: 'categoryName' })
  })

  it('menolak ikon kosong dan kategori yang tidak ada', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')

    await expect(services.categories.updateCategory(food.id, { icon: '' })).rejects.toMatchObject({
      field: 'icon',
    })
    await expect(
      services.categories.updateCategory('tidak-ada', { name: 'X' }),
    ).rejects.toBeInstanceOf(RecordNotFoundError)
  })
})

describe('CategoryService — menonaktifkan dan mengaktifkan', () => {
  it('menonaktifkan lalu mengaktifkan kembali tanpa menghapus data', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')

    const off = await services.categories.setCategoryActive(food.id, false)
    const afterOff = await services.categories.listCategories({
      type: 'expense',
      includeInactive: true,
    })
    const on = await services.categories.setCategoryActive(food.id, true)

    expect(off.isActive).toBe(false)
    expect(afterOff.map((category) => category.id)).toContain(food.id)
    expect(on.isActive).toBe(true)
  })

  it('menolak menonaktifkan kategori aktif terakhir pada suatu jenis, tetapi tidak jenis lain', async () => {
    const { db, services } = createFinanceTestContext()
    const incomes = await services.categories.listCategories({ type: 'income' })
    const [keep, ...rest] = incomes
    for (const category of rest) await services.categories.setCategoryActive(category.id, false)

    await expect(services.categories.setCategoryActive(keep.id, false)).rejects.toMatchObject({
      field: 'isActive',
    })

    const food = await findCategory(db, 'Makanan', 'expense')
    expect((await services.categories.setCategoryActive(food.id, false)).isActive).toBe(false)
  })

  it('menolak nilai bukan boolean dan kategori yang tidak ada', async () => {
    const { db, services } = createFinanceTestContext()
    const food = await findCategory(db, 'Makanan', 'expense')

    await expect(
      services.categories.setCategoryActive(food.id, 'ya' as unknown as boolean),
    ).rejects.toMatchObject({ field: 'isActive' })
    await expect(services.categories.setCategoryActive('tidak-ada', false)).rejects.toBeInstanceOf(
      RecordNotFoundError,
    )
  })
})

describe('CategoryService — kategori nonaktif pada transaksi lama', () => {
  async function withFoodTransaction() {
    const context = createFinanceTestContext()
    const { db, services } = context
    await seedFinancialProfile(db)
    const food = await findCategory(db, 'Makanan', 'expense')
    const transaction = await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: new Date(2026, 0, 10),
    })
    await services.categories.setCategoryActive(food.id, false)
    return { ...context, food, transaction }
  }

  it('transaksi lama tetap dapat dibaca dan diedit selama kategorinya tidak diganti', async () => {
    const { services, food, transaction } = await withFoodTransaction()

    const listed = await services.transactions.listTransactions()
    const edited = await services.transactions.updateTransaction(transaction.id, {
      name: 'Kopi susu',
    })

    expect(listed[0].categoryId).toBe(food.id)
    expect(edited).toMatchObject({ name: 'Kopi susu', categoryId: food.id })
  })

  it('transaksi baru tidak boleh memakai kategori nonaktif', async () => {
    const { services, food } = await withFoodTransaction()

    await expect(
      services.transactions.createTransaction({
        name: 'Teh',
        amount: 5_000,
        type: 'expense',
        categoryId: food.id,
        transactionDate: new Date(2026, 0, 11),
      }),
    ).rejects.toMatchObject({ field: 'categoryId' })
  })
})
