import { describe, expect, it } from 'vitest'

import { createDefaultCategories } from '@/core/database/defaultCategories'
import type { Category } from '@/types/finance'

import {
  parseTransactionText,
  suggestCategory,
  type ParseContext,
  type ParsedTransaction,
} from './transactionParser'

// Kamis, 15 Januari 2026 10:30 WIB
const now = new Date('2026-01-15T03:30:00Z')
const categories = createDefaultCategories(now)

const context = (overrides: Partial<ParseContext> = {}): ParseContext => ({
  now,
  timeZone: 'Asia/Jakarta',
  categories,
  ...overrides,
})

const parse = (text: string, overrides: Partial<ParseContext> = {}): ParsedTransaction =>
  parseTransactionText(text, context(overrides))

const wib = (iso: string) => new Date(`${iso}+07:00`)

describe('Pengeluaran dan pemasukan sederhana (contoh dari tugas)', () => {
  it('Beli kopi 25rb → pengeluaran Rp25.000 kategori Makanan', () => {
    const result = parse('Beli kopi 25rb')

    expect(result).toMatchObject({
      name: 'Beli kopi',
      amount: 25_000,
      type: 'expense',
      categorySource: 'keyword',
      dateSource: 'default',
      issues: [],
      isComplete: true,
    })
    expect(result.category?.name).toBe('Makanan')
    expect(result.transactionDate).toEqual(wib('2026-01-15T10:30:00'))
  })

  it('Makan siang 30 ribu → Makanan Rp30.000', () => {
    const result = parse('Makan siang 30 ribu')

    expect(result).toMatchObject({ name: 'Makan siang', amount: 30_000, type: 'expense' })
    expect(result.category?.name).toBe('Makanan')
  })

  it('Beli bensin 50.000 → Transportasi Rp50.000', () => {
    const result = parse('Beli bensin 50.000')

    expect(result).toMatchObject({ amount: 50_000, type: 'expense' })
    expect(result.category?.name).toBe('Transportasi')
  })

  it('Dapat gaji 5 juta → pemasukan Gaji Rp5.000.000', () => {
    const result = parse('Dapat gaji 5 juta')

    expect(result).toMatchObject({ name: 'Dapat gaji', amount: 5_000_000, type: 'income' })
    expect(result.category?.name).toBe('Gaji')
    expect(result.isComplete).toBe(true)
  })

  it('Bayar listrik 350 ribu → Tagihan Rp350.000', () => {
    const result = parse('Bayar listrik 350 ribu')

    expect(result).toMatchObject({ name: 'Bayar listrik', amount: 350_000, type: 'expense' })
    expect(result.category?.name).toBe('Tagihan')
  })
})

describe('Contoh dari PRD', () => {
  it.each([
    ['makan siang 25rb', 'expense', 25_000, 'Makanan'],
    ['bensin 50 ribu', 'expense', 50_000, 'Transportasi'],
    ['gaji 5jt', 'income', 5_000_000, 'Gaji'],
    ['dapat uang 500k', 'income', 500_000, 'Lainnya'],
    ['kopi 20 ribu', 'expense', 20_000, 'Makanan'],
    ['freelance 750k', 'income', 750_000, 'Freelance'],
    ['kopi 25rb', 'expense', 25_000, 'Makanan'],
    ['gaji 5jt', 'income', 5_000_000, 'Gaji'],
  ] as const)('%s', (text, type, amount, categoryName) => {
    const result = parse(text)

    expect(result.type).toBe(type)
    expect(result.amount).toBe(amount)
    expect(result.category?.name).toBe(categoryName)
    expect(result.category?.type).toBe(type)
    expect(result.isComplete).toBe(true)
  })
})

describe('Format nominal', () => {
  it.each([
    ['beli kopi 25rb', 25_000],
    ['beli kopi 25 rb', 25_000],
    ['beli kopi 25ribu', 25_000],
    ['beli kopi 25 ribu', 25_000],
    ['beli kopi 50k', 50_000],
    ['beli kopi 50K', 50_000],
    ['beli laptop 1jt', 1_000_000],
    ['beli laptop 1 jt', 1_000_000],
    ['beli laptop 5 juta', 5_000_000],
    ['beli laptop 1,5jt', 1_500_000],
    ['beli laptop 1.5 juta', 1_500_000],
    ['beli laptop 2,75jt', 2_750_000],
    ['beli laptop 0,5 juta', 500_000],
    ['beli laptop 1,5k', 1_500],
    ['beli kopi Rp50.000', 50_000],
    ['beli kopi Rp 50.000', 50_000],
    ['beli laptop rp. 1.250.000', 1_250_000],
    ['beli kopi 50000', 50_000],
    ['beli laptop 1.250.000', 1_250_000],
    ['beli kopi 25000 rupiah', 25_000],
    ['beli kopi 25rb.', 25_000],
    ['BELI KOPI 25RB', 25_000],
    ['25rb beli kopi', 25_000],
    ['beli 3 laptop 1 miliar', 1_000_000_000],
  ])('%s → %i', (text, expected) => {
    expect(parse(text).amount).toBe(expected)
  })

  it('angka kecil tanpa satuan (mis. jumlah barang) tidak dianggap nominal', () => {
    const result = parse('beli 2 kopi 25rb')

    expect(result.amount).toBe(25_000)
    expect(result.name).toBe('Beli 2 kopi')
  })

  it('angka kecil tanpa satuan saja: nominal dianggap belum jelas dan tidak ditebak', () => {
    const result = parse('beli kopi 25')

    expect(result.amount).toBeNull()
    expect(result.issues).toContainEqual({ code: 'amount-missing', weakNumbers: ['25'] })
    expect(result.isComplete).toBe(false)
  })

  it('tanpa angka sama sekali', () => {
    const result = parse('beli kopi')

    expect(result.amount).toBeNull()
    expect(result.issues).toContainEqual({ code: 'amount-missing', weakNumbers: [] })
    expect(result.type).toBe('expense')
    expect(result.isComplete).toBe(false)
  })

  it('beberapa nominal berbeda: tidak menebak dan menyediakan kandidat', () => {
    const result = parse('beli kopi 25rb dan roti 15rb')

    expect(result.amount).toBeNull()
    expect(result.amountCandidates).toEqual([25_000, 15_000])
    expect(result.issues).toContainEqual({ code: 'amount-multiple', candidates: [25_000, 15_000] })
  })

  it('nominal yang sama disebut dua kali dihitung satu nominal', () => {
    expect(parse('beli kopi 25rb 25 ribu').amount).toBe(25_000)
  })

  it('desimal tanpa satuan tidak valid sebagai rupiah', () => {
    expect(parse('beli kopi 12,5').amount).toBeNull()
  })

  it('angka yang melebihi batas aman tidak menghasilkan nominal', () => {
    const result = parse('beli kopi 99999999999999999999')

    expect(result.amount).toBeNull()
    expect(Number.isSafeInteger(result.amount ?? 0)).toBe(true)
  })

  it('satuan menempel pada kata lain (25kg) bukan nominal', () => {
    expect(parse('beli beras 25kg').amount).toBeNull()
  })
})

describe('Jenis transaksi', () => {
  it('kata kerja pemasukan menentukan pemasukan', () => {
    expect(parse('terima transferan 1jt').type).toBe('income')
    expect(parse('uang masuk 200rb').type).toBe('income')
  })

  it('kata kerja pengeluaran menentukan pengeluaran', () => {
    expect(parse('bayar parkir 5rb').type).toBe('expense')
    expect(parse('belanja bulanan 500rb').type).toBe('expense')
  })

  it('kata kerja eksplisit lebih kuat daripada kata kunci kategori', () => {
    // "hadiah" bernuansa pemasukan, tetapi "beli" jelas pengeluaran.
    const result = parse('beli hadiah 100rb')

    expect(result.type).toBe('expense')
    expect(result.category?.name).toBe('Lainnya')
    expect(result.category?.type).toBe('expense')
  })

  it('tanpa petunjuk jenis: ambigu, jenis dan kategori tidak ditebak', () => {
    const result = parse('uang 500k')

    expect(result.type).toBeNull()
    expect(result.category).toBeNull()
    expect(result.amount).toBe(500_000)
    expect(result.issues).toContainEqual({ code: 'type-ambiguous' })
    expect(result.isComplete).toBe(false)
  })

  it('hanya nominal: ambigu dan nama belum ada', () => {
    const result = parse('500k')

    expect(result.issues.map((issue) => issue.code)).toEqual(['type-ambiguous', 'name-missing'])
    expect(result.name).toBe('')
  })

  it('petunjuk pemasukan dan pengeluaran bersamaan: ambigu', () => {
    const result = parse('dapat uang beli kopi 20rb')

    expect(result.type).toBeNull()
    expect(result.issues).toContainEqual({ code: 'type-ambiguous' })
  })

  it('kata kunci kategori yang bertentangan jenis tanpa kata kerja: ambigu', () => {
    expect(parse('gaji kopi 20rb').type).toBeNull()
  })
})

describe('Penentuan kategori', () => {
  it.each([
    ['beli kopi 25rb', 'Makanan'],
    ['bayar parkir 5rb', 'Transportasi'],
    ['beli sepatu 300rb', 'Belanja'],
    ['bayar wifi 300rb', 'Tagihan'],
    ['nonton bioskop 50rb', 'Hiburan'],
    ['beli obat 40rb', 'Kesehatan'],
    ['bayar spp 500rb', 'Pendidikan'],
    ['terima dividen 100rb', 'Investasi'],
    ['dapat kado 100rb', 'Hadiah'],
    ['jualan 200rb', 'Bisnis'],
  ])('%s → %s', (text, expected) => {
    expect(parse(text).category?.name).toBe(expected)
  })

  it('kategori tidak ditemukan: memakai Lainnya sesuai jenis (PRD 4.4)', () => {
    const expense = parse('beli pijat 100rb')
    const income = parse('dapat rejeki 100rb')

    expect(expense.category).toMatchObject({ name: 'Lainnya', type: 'expense' })
    expect(expense.categorySource).toBe('fallback')
    expect(income.category).toMatchObject({ name: 'Lainnya', type: 'income' })
  })

  it('nama kategori buatan pengguna dikenali langsung dan diutamakan', () => {
    const custom: Category = {
      id: 'custom-hobi',
      name: 'Hobi',
      type: 'expense',
      icon: 'x',
      isDefault: false,
      isActive: true,
      createdAt: now,
      updatedAt: now,
    }

    const result = parse('beli hobi kopi 100rb', { categories: [...categories, custom] })

    expect(result.category?.id).toBe('custom-hobi')
    expect(result.categorySource).toBe('name')
  })

  it('kategori nonaktif tidak dipakai', () => {
    const inactive = categories.map((category) =>
      category.name === 'Makanan' ? { ...category, isActive: false } : category,
    )

    const result = parse('beli kopi 25rb', { categories: inactive })

    expect(result.category?.name).toBe('Lainnya')
    expect(result.categorySource).toBe('fallback')
  })

  it('hanya memakai kategori yang ada pada daftar yang diberikan (bukan daftar tersendiri)', () => {
    const withoutFood = categories.filter((category) => category.name !== 'Makanan')

    const result = parse('beli kopi 25rb', { categories: withoutFood })

    expect(result.category?.name).toBe('Lainnya')
    expect(withoutFood).not.toContain(result.category?.name === 'Makanan')
  })

  it('tanpa kategori Lainnya dan tanpa kecocokan: kategori kosong dan ditandai', () => {
    const none = categories.filter((category) => category.name !== 'Lainnya')

    const result = parse('beli pijat 100rb', { categories: none })

    expect(result.category).toBeNull()
    expect(result.categorySource).toBe('none')
    expect(result.issues).toContainEqual({ code: 'category-missing' })
    expect(result.isComplete).toBe(false)
  })

  describe('kategori cadangan dikenali lewat ID, bukan nama', () => {
    const withFallback = (change: (category: Category) => Category | null) =>
      categories.flatMap((category) => {
        if (category.name !== 'Lainnya') return [category]
        const next = change(category)
        return next ? [next] : []
      })

    it('Lainnya diganti nama: tetap menjadi cadangan dengan nama barunya', () => {
      const renamed = withFallback((category) => ({ ...category, name: 'Serba-serbi' }))

      const result = parse('beli pijat 100rb', { categories: renamed })

      expect(result.category).toMatchObject({ name: 'Serba-serbi', type: 'expense' })
      expect(result.categorySource).toBe('fallback')
      expect(result.isComplete).toBe(true)
      expect(suggestCategory('kopi', 'income', renamed).category?.name).toBe('Serba-serbi')
    })

    it('Lainnya yang diganti nama tidak dicocokkan sebagai nama kategori biasa', () => {
      const renamed = withFallback((category) => ({ ...category, name: 'Pijat' }))

      const result = parse('beli pijat 100rb', { categories: renamed })

      expect(result.categorySource).toBe('fallback')
    })

    it('Lainnya dinonaktifkan: tidak dipakai, kategori kosong dan pengguna diminta memilih', () => {
      const inactive = withFallback((category) => ({ ...category, isActive: false }))

      const result = parse('beli pijat 100rb', { categories: inactive })

      expect(result.category).toBeNull()
      expect(result.categorySource).toBe('none')
      expect(result.issues).toContainEqual({ code: 'category-missing' })
      expect(result.isComplete).toBe(false)
      expect(suggestCategory('pijat', 'expense', inactive).category).toBeNull()
    })

    it('Lainnya tidak tersedia: kategori kosong dan pengguna diminta memilih', () => {
      const missing = withFallback(() => null)

      const result = parse('dapat rejeki 100rb', { categories: missing })

      expect(result.category).toBeNull()
      expect(result.issues).toContainEqual({ code: 'category-missing' })
    })

    it('kategori buatan pengguna bernama "Lainnya" bukan cadangan', () => {
      const custom: Category = {
        id: 'custom-lainnya',
        name: 'Lainnya',
        type: 'expense',
        icon: 'x',
        isDefault: false,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      }
      const renamedDefault = withFallback((category) => ({ ...category, name: 'Serba-serbi' }))
      const onlyCustom = [
        ...renamedDefault.filter((category) => category.name !== 'Serba-serbi'),
        custom,
      ]

      const result = parse('beli pijat 100rb', { categories: onlyCustom })

      expect(result.category).toBeNull()
    })

    it('kategori nonaktif tidak pernah dipilih, termasuk lewat nama atau kata kunci', () => {
      const inactive = categories.map((category) => ({ ...category, isActive: false }))

      for (const text of ['beli kopi 25rb', 'dapat gaji 5jt', 'beli pijat 100rb']) {
        expect(parse(text, { categories: inactive }).category).toBeNull()
      }
    })
  })

  it('suggestCategory mengikuti jenis yang dipilih pengguna', () => {
    expect(suggestCategory('gaji', 'income', categories).category?.name).toBe('Gaji')
    expect(suggestCategory('kopi', 'income', categories).category?.name).toBe('Lainnya')
    expect(suggestCategory('kopi', 'expense', categories).category?.name).toBe('Makanan')
  })
})

describe('Tanggal dan jam', () => {
  it('tanpa tanggal: hari ini dan jam sekarang menurut zona waktu profil', () => {
    const result = parse('beli kopi 25rb')

    expect(result.dateSource).toBe('default')
    expect(result.transactionDate).toEqual(wib('2026-01-15T10:30:00'))
  })

  it('zona waktu profil menentukan "hari ini"', () => {
    // 2026-01-15 03:30Z = 14 Jan 22:30 di New York.
    const result = parse('beli kopi 25rb', { timeZone: 'America/New_York' })

    expect(result.transactionDate).toEqual(now)
    expect(
      parse('beli kopi 25rb kemarin', { timeZone: 'America/New_York' }).transactionDate,
    ).toEqual(new Date('2026-01-14T03:30:00Z')) // 13 Jan 22:30 EST
  })

  it.each([
    ['kemarin', '2026-01-14'],
    ['kemaren', '2026-01-14'],
    ['semalam', '2026-01-14'],
    ['kemarin lusa', '2026-01-13'],
    ['3 hari lalu', '2026-01-12'],
    ['2 hari yang lalu', '2026-01-13'],
    ['hari ini', '2026-01-15'],
    ['tadi pagi', '2026-01-15'],
    ['tadi malam', '2026-01-14'],
  ])('kata relatif "%s" → %s', (phrase, date) => {
    const result = parse(`beli kopi 25rb ${phrase}`)

    expect(result.transactionDate).toEqual(wib(`${date}T10:30:00`))
    expect(result.dateSource).toBe('explicit')
    expect(result.name).toBe('Beli kopi')
    expect(result.amount).toBe(25_000)
  })

  it.each([
    ['tgl 10', '2026-01-10'],
    ['tanggal 5', '2026-01-05'],
    ['tgl 20', '2025-12-20'],
    ['5 januari', '2026-01-05'],
    ['5 Jan 2026', '2026-01-05'],
    ['5 des', '2025-12-05'],
    ['5 desember 2025', '2025-12-05'],
    ['20 maret 2024', '2024-03-20'],
    ['05/01/2026', '2026-01-05'],
    ['5-1', '2026-01-05'],
    ['31/12/25', '2025-12-31'],
  ])('tanggal eksplisit "%s" → %s', (phrase, date) => {
    const result = parse(`beli kopi 25rb ${phrase}`)

    expect(result.transactionDate).toEqual(wib(`${date}T10:30:00`))
    expect(result.dateSource).toBe('explicit')
    expect(result.amount).toBe(25_000)
    expect(result.name).toBe('Beli kopi')
  })

  it('tanggal tidak valid diabaikan dan tidak menggeser nominal', () => {
    const result = parse('beli kopi 25rb 31 februari')

    expect(result.dateSource).toBe('default')
    expect(result.amount).toBe(25_000)
  })

  it('tanggal di awal kalimat tidak dianggap nominal', () => {
    const result = parse('5 januari 2026 beli kopi 25rb')

    expect(result.amount).toBe(25_000)
    expect(result.transactionDate).toEqual(wib('2026-01-05T10:30:00'))
  })

  it.each([
    ['jam 8 malam', '2026-01-15T20:00:00'],
    ['jam 8 pagi', '2026-01-15T08:00:00'],
    ['jam 1 siang', '2026-01-15T13:00:00'],
    ['jam 4 sore', '2026-01-15T16:00:00'],
    ['jam 14.30', '2026-01-15T14:30:00'],
    ['pukul 07:15', '2026-01-15T07:15:00'],
    ['08:45', '2026-01-15T08:45:00'],
    ['jam 12 malam', '2026-01-15T00:00:00'],
  ])('jam "%s" → %s', (phrase, expected) => {
    const result = parse(`beli kopi 25rb ${phrase}`)

    expect(result.transactionDate).toEqual(wib(expected))
    expect(result.dateSource).toBe('explicit')
    expect(result.amount).toBe(25_000)
  })

  it('tanggal dan jam bersama', () => {
    const result = parse('makan malam 80rb kemarin jam 7 malam')

    expect(result.transactionDate).toEqual(wib('2026-01-14T19:00:00'))
    expect(result.name).toBe('Makan malam')
    expect(result.amount).toBe(80_000)
  })

  it('jam tidak valid diabaikan', () => {
    expect(parse('beli kopi 25rb jam 25').dateSource).toBe('default')
  })
})

describe('Nama transaksi', () => {
  it('membersihkan kata penghubung dan tanda baca di tepi', () => {
    expect(parse('Bayar listrik sebesar 350 ribu').name).toBe('Bayar listrik')
    expect(parse('beli kopi, 25rb.').name).toBe('Beli kopi')
    expect(parse('beli kopi seharga Rp 25.000').name).toBe('Beli kopi')
    expect(parse('25rb kopi').name).toBe('Kopi')
  })

  it('mempertahankan huruf asli kecuali huruf pertama dikapitalkan', () => {
    expect(parse('beli di Indomaret 50rb').name).toBe('Beli di Indomaret')
  })

  it('hanya nominal: nama belum ada', () => {
    const result = parse('25rb')

    expect(result.name).toBe('')
    expect(result.issues).toContainEqual({ code: 'name-missing' })
  })
})

describe('Input kosong dan tidak lazim', () => {
  it.each(['', '   ', '\n'])('input kosong "%s"', (text) => {
    const result = parse(text)

    expect(result.issues).toEqual([{ code: 'empty-input' }])
    expect(result.isComplete).toBe(false)
    expect(result.amount).toBeNull()
    expect(result.type).toBeNull()
  })

  it.each(['!!!', '0', '000', 'Rp', '1.2.3', ',,,', '25rb rb', 'jam', 'tgl', '😀 25rb', 'ÀÉÎ 1jt'])(
    'tidak pernah melempar error: "%s"',
    (text) => {
      expect(() => parse(text)).not.toThrow()
      const result = parse(text)
      if (result.amount !== null) expect(Number.isSafeInteger(result.amount)).toBe(true)
    },
  )

  it('deterministik: input sama menghasilkan hasil sama', () => {
    expect(parse('beli kopi 25rb kemarin')).toEqual(parse('beli kopi 25rb kemarin'))
  })

  it('tidak mengubah daftar kategori masukan', () => {
    const snapshot = JSON.stringify(categories)

    parse('beli kopi 25rb')

    expect(JSON.stringify(categories)).toBe(snapshot)
  })
})
