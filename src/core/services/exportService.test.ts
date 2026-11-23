import { afterEach, describe, expect, it } from 'vitest'

import type { SavableFile } from '@/core/platform/file/fileSaver'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { closeTestDatabases, findCategory, openTestDatabase } from '@/test/testDatabase'

import { createFinanceServices } from '.'
import { FinancialProfileNotSetError, NothingToExportError } from './errors'

const zone = getDeviceTimeZone()
const at = (month: number, day: number, hour: number) =>
  zonedTimeToInstant({ year: 2026, month, day }, hour, 0, zone)
const NOW = new Date(2026, 1, 20, 10, 0, 0)

const decode = (file: SavableFile) => new TextDecoder('latin1').decode(file.data)
const csvLines = (file: SavableFile) =>
  // TextDecoder membuang BOM UTF-8 secara bawaan; keberadaannya diuji terpisah.
  new TextDecoder().decode(file.data).split('\r\n').slice(0, -1)
const pdfTexts = (file: SavableFile) =>
  [...decode(file).matchAll(/\(((?:\\.|[^\\)])*)\) Tj/g)].map((match) =>
    match[1].replace(/\\(.)/g, '$1'),
  )

afterEach(async () => {
  await closeTestDatabases()
})

/** Saldo awal Rp1.000.000 (1 Jan 2026); transaksi Januari–Februari, satu di Sampah. */
async function setup() {
  const saved: SavableFile[] = []
  const db = openTestDatabase()
  const services = createFinanceServices(db, {
    now: () => new Date(NOW),
    saveFile: async (file) => {
      saved.push(file)
    },
  })
  await services.profile.saveOpeningBalance({ amount: 1_000_000, date: at(1, 1, 12) })

  const food = await findCategory(db, 'Makanan', 'expense')
  const salary = await findCategory(db, 'Gaji', 'income')
  const transport = await findCategory(db, 'Transportasi', 'expense')
  const make = (
    name: string,
    amount: number,
    type: 'income' | 'expense',
    categoryId: string,
    date: Date,
    notes?: string,
  ) =>
    services.transactions.createTransaction({
      name,
      amount,
      type,
      categoryId,
      transactionDate: date,
      notes,
    })

  await make('Kopi', 25_000, 'expense', food.id, at(1, 12, 9), 'tanpa gula, "dingin"')
  await make('Gaji Januari', 5_000_000, 'income', salary.id, at(1, 12, 18))
  const deleted = await make('Dihapus', 99_000, 'expense', food.id, at(1, 15, 9))
  await make('=SUM(1,2)', 100, 'expense', food.id, at(1, 20, 9))
  await make('Bensin', 50_000, 'expense', transport.id, at(2, 3, 8))
  await services.transactions.softDeleteTransaction(deleted.id)

  return { db, services, saved, food, transport }
}

describe('ExportService — CSV', () => {
  it('semua transaksi: hanya transaksi aktif, terbaru dulu, tanpa Saldo Awal, kolom sesuai PRD', async () => {
    const { services } = await setup()

    const file = await services.exports.buildCsv({ kind: 'all' })
    const lines = csvLines(file)

    expect([...file.data.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]) // BOM UTF-8 untuk Excel
    expect(file.mimeType).toBe('text/csv;charset=utf-8')
    expect(file.filename).toBe('nadi-transaksi-semua-2026-02-20.csv')
    expect(lines).toHaveLength(5)
    expect(lines[0]).toBe('Tanggal;Nama;Jenis;Kategori;Nominal;Catatan;Sumber')
    expect(lines[1]).toBe('03/02/2026 08:00;Bensin;Pengeluaran;Transportasi;50000;;Manual')
    expect(lines[2]).toContain(";'=SUM(1,2);")
    expect(lines[3]).toBe('12/01/2026 18:00;Gaji Januari;Pemasukan;Gaji;5000000;;Manual')
    expect(lines[4]).toBe(
      '12/01/2026 09:00;Kopi;Pengeluaran;Makanan;25000;"tanpa gula, ""dingin""";Manual',
    )
    expect(lines.join('\n')).not.toContain('Dihapus')
    expect(lines.join('\n')).not.toContain('Saldo')
    expect(lines.join('\n')).not.toContain('1000000')
  })

  it('transaksi sebelum tanggal mulai tetap diekspor dan ditandai di Catatan tanpa kolom baru', async () => {
    const { services } = await setup()
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: at(1, 13, 12),
      confirmChange: true,
    })

    const lines = csvLines(await services.exports.buildCsv({ kind: 'all' }))

    expect(lines).toHaveLength(5)
    for (const line of lines) expect(line.split(';').length).toBeGreaterThanOrEqual(7)
    const kopi = lines.find((line) => line.includes(';Kopi;'))
    const gaji = lines.find((line) => line.includes(';Gaji Januari;'))
    const bensin = lines.find((line) => line.includes(';Bensin;'))
    expect(kopi).toContain(
      '[Sebelum tanggal mulai pencatatan, tidak dihitung ke saldo dan total] tanpa gula',
    )
    expect(gaji).toContain(
      ';[Sebelum tanggal mulai pencatatan, tidak dihitung ke saldo dan total];',
    )
    expect(bensin).toBe('03/02/2026 08:00;Bensin;Pengeluaran;Transportasi;50000;;Manual')
  })

  it('berdasarkan periode dan filter: mengikuti bulan, jenis, kategori, dan pencarian', async () => {
    const { services, transport } = await setup()
    const base = { type: 'all', categoryId: 'all', query: '' } as const

    const january = csvLines(
      await services.exports.buildCsv({
        kind: 'filter',
        filter: { ...base, period: { kind: 'month', month: '2026-01' } },
      }),
    )
    const incomeOnly = csvLines(
      await services.exports.buildCsv({
        kind: 'filter',
        filter: { ...base, type: 'income', period: { kind: 'month', month: '2026-01' } },
      }),
    )
    const byCategory = await services.exports.buildCsv({
      kind: 'filter',
      filter: {
        ...base,
        categoryId: transport.id,
        period: { kind: 'range', from: '2026-01-01', to: '2026-02-28' },
      },
    })
    const searched = csvLines(
      await services.exports.buildCsv({
        kind: 'filter',
        filter: { ...base, query: 'kopi', period: { kind: 'month', month: '2026-01' } },
      }),
    )

    expect(january).toHaveLength(4)
    expect(incomeOnly).toHaveLength(2)
    expect(incomeOnly[1]).toContain('Gaji Januari')
    expect(csvLines(byCategory)).toHaveLength(2)
    expect(byCategory.filename).toBe('nadi-transaksi-2026-01-01_2026-02-28.csv')
    expect(searched).toHaveLength(2)
    expect(searched[1]).toContain('Kopi')
  })

  it('nama kategori nonaktif tetap tampil dan kategori yang hilang menjadi "Tanpa kategori"', async () => {
    const { db, services, food } = await setup()
    await services.categories.setCategoryActive(food.id, false)
    const orphan = await services.transactions.createTransaction({
      name: 'Yatim',
      amount: 1_000,
      type: 'income',
      categoryId: (await findCategory(db, 'Hadiah', 'income')).id,
      transactionDate: at(2, 4, 9),
    })
    await db.transactions.update(orphan.id, { categoryId: 'tidak-ada' })

    const lines = csvLines(await services.exports.buildCsv({ kind: 'all' }))

    expect(lines.find((line) => line.includes(';Kopi;'))).toContain(';Makanan;')
    expect(lines.find((line) => line.includes('Yatim'))).toContain(';Tanpa kategori;')
  })

  it('cakupan tanpa transaksi ditolak dan tidak ada berkas disimpan', async () => {
    const { services, saved } = await setup()

    await expect(
      services.exports.exportCsv({
        kind: 'filter',
        filter: {
          period: { kind: 'month', month: '2025-06' },
          type: 'all',
          categoryId: 'all',
          query: '',
        },
      }),
    ).rejects.toBeInstanceOf(NothingToExportError)
    expect(saved).toHaveLength(0)
  })

  it('periode tidak valid ditolak sebagai ValidationError', async () => {
    const { services } = await setup()

    await expect(
      services.exports.buildCsv({
        kind: 'filter',
        filter: {
          period: { kind: 'range', from: '2026-02-10', to: '2026-02-01' },
          type: 'all',
          categoryId: 'all',
          query: '',
        },
      }),
    ).rejects.toMatchObject({ name: 'ValidationError', field: 'period' })
  })

  it('exportCsv menyerahkan berkas ke adapter dan mengembalikan nama berkas', async () => {
    const { services, saved } = await setup()

    const result = await services.exports.exportCsv({ kind: 'all' })

    expect(result.filename).toBe(saved[0].filename)
    expect(saved).toHaveLength(1)
  })

  it('kegagalan adapter diteruskan agar UI dapat memberi tahu pengguna', async () => {
    const db = openTestDatabase()
    const services = createFinanceServices(db, {
      saveFile: async () => {
        throw new Error('disk penuh')
      },
    })
    await services.profile.saveOpeningBalance({ amount: 0, date: at(1, 1, 12) })
    await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 1_000,
      type: 'expense',
      categoryId: (await findCategory(db, 'Makanan', 'expense')).id,
      transactionDate: at(1, 2, 9),
    })

    await expect(services.exports.exportCsv({ kind: 'all' })).rejects.toThrow('disk penuh')
  })

  it('profil belum diatur ditolak', async () => {
    const services = createFinanceServices(openTestDatabase())

    await expect(services.exports.buildCsv({ kind: 'all' })).rejects.toBeInstanceOf(
      FinancialProfileNotSetError,
    )
  })
})

describe('ExportService — PDF', () => {
  it('laporan bulan: periode, total, selisih, saldo, Saldo Awal sebagai entri khusus, dan daftar', async () => {
    const { services } = await setup()

    const file = await services.exports.buildPdf({ kind: 'month', month: '2026-01' })
    const texts = pdfTexts(file)

    expect(file.mimeType).toBe('application/pdf')
    expect(file.filename).toBe('nadi-laporan-2026-01.pdf')
    expect(decode(file).startsWith('%PDF-1.4')).toBe(true)
    expect(texts).toEqual(
      expect.arrayContaining([
        'Januari 2026',
        'Rp5.000.000', // total pemasukan (Saldo Awal tidak dihitung)
        'Rp25.100', // 25.000 + 100 (transaksi Sampah tidak dihitung)
        '+Rp4.974.900', // selisih
        // saldo saat ini (bukan akhir periode): 1.000.000 + 5.000.000 − 25.100 − 50.000
        'Saldo saat ini',
        'Rp5.924.900 (per 20/02/2026 10:00)',
        'Daftar transaksi (3)',
        'Saldo Awal',
        'Bukan pemasukan',
        'Rp1.000.000',
        'Kopi',
        'Gaji Januari',
        '+Rp5.000.000',
        '-Rp25.000',
      ]),
    )
    expect(texts).not.toContain('Dihapus')
    expect(texts).not.toContain('Bensin') // Februari di luar periode
  })

  it('Saldo Awal tidak muncul pada periode yang tidak memuat tanggal mulai', async () => {
    const { services } = await setup()

    const texts = pdfTexts(await services.exports.buildPdf({ kind: 'month', month: '2026-02' }))

    expect(texts).not.toContain('Saldo Awal')
    expect(texts).toContain('Bensin')
    expect(texts).toContain('Rp0') // tidak ada pemasukan Februari
  })

  it('rentang khusus: label periode dan nama berkas memakai tanggal awal-akhir', async () => {
    const { services } = await setup()

    const file = await services.exports.buildPdf({
      kind: 'range',
      from: '2026-01-10',
      to: '2026-02-10',
    })

    expect(file.filename).toBe('nadi-laporan-2026-01-10_2026-02-10.pdf')
    // Byte 0x96 (en dash WinAnsi) dibaca oleh decoder "latin1" peramban/Node sebagai U+2013.
    expect(pdfTexts(file)).toContain('10/01/2026 – 10/02/2026')
  })

  it('transaksi sebelum tanggal mulai tampil bertanda dan tidak masuk total', async () => {
    const { services } = await setup()
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: at(1, 13, 12),
      confirmChange: true,
    })

    const texts = pdfTexts(await services.exports.buildPdf({ kind: 'month', month: '2026-01' }))

    expect(texts).toContain('-Rp25.000 *') // Kopi 12 Jan: sebelum 13 Jan
    expect(texts).toContain('Rp100') // hanya transaksi 20 Jan yang dihitung
    expect(texts).toContain(
      '* Sebelum tanggal mulai pencatatan, tidak dihitung ke saldo dan total.',
    )
  })

  it('urutan terbaru ke terlama seperti Riwayat; Saldo Awal di bawah transaksi yang dihitung', async () => {
    const { services } = await setup()
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: at(1, 13, 12),
      confirmChange: true,
    })

    const texts = pdfTexts(await services.exports.buildPdf({ kind: 'month', month: '2026-01' }))
    const order = ['=SUM(1,2)', 'Saldo Awal', 'Gaji Januari', 'Kopi'].map((name) =>
      texts.indexOf(name),
    )

    expect(order.every((index) => index >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
  })

  it('karakter yang tidak didukung: huruf berdiakritik disederhanakan, sisanya "?" dan pengguna diberi tahu', async () => {
    const { services, saved, food } = await setup()
    await services.transactions.createTransaction({
      name: 'Kopi 日本 😀 Māori Café',
      amount: 1_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: at(1, 25, 9),
    })

    const result = await services.exports.exportPdf({ kind: 'month', month: '2026-01' })
    const texts = pdfTexts(saved[0])

    expect(result.notice).toBe(
      'Sebagian karakter tidak didukung PDF dan diganti “?”. Gunakan CSV untuk teks lengkap.',
    )
    expect(texts).toContain('Kopi ? ? Maori Café')
    expect(texts).toContain(result.notice)
  })

  it('tanpa karakter yang tidak didukung: tidak ada catatan dan tidak ada notice', async () => {
    const { services, saved } = await setup()

    const result = await services.exports.exportPdf({ kind: 'month', month: '2026-01' })

    expect(result.notice).toBeUndefined()
    expect(pdfTexts(saved[0]).some((text) => text.includes('tidak didukung'))).toBe(false)
  })

  it('periode tanpa transaksi ditolak, termasuk bila hanya Saldo Awal yang ada', async () => {
    const { services, saved } = await setup()
    const db = openTestDatabase()
    const empty = createFinanceServices(db)
    await empty.profile.saveOpeningBalance({ amount: 5_000, date: at(1, 1, 12) })

    await expect(
      services.exports.exportPdf({ kind: 'month', month: '2025-06' }),
    ).rejects.toBeInstanceOf(NothingToExportError)
    await expect(
      empty.exports.buildPdf({ kind: 'month', month: '2026-01' }),
    ).rejects.toBeInstanceOf(NothingToExportError)
    expect(saved).toHaveLength(0)
  })

  it('periode tidak valid ditolak', async () => {
    const { services } = await setup()

    await expect(
      services.exports.buildPdf({ kind: 'month', month: '2026-13' }),
    ).rejects.toMatchObject({ field: 'period' })
  })

  it('ringkasan PDF sama dengan BalanceService (sumber perhitungan tunggal)', async () => {
    const { services } = await setup()
    const balance = await services.balance.getBalance()

    const texts = pdfTexts(await services.exports.buildPdf({ kind: 'month', month: '2026-01' }))

    const expected = `Rp${new Intl.NumberFormat('id-ID').format(balance.currentBalance)} (per `
    expect(texts.some((text) => text.startsWith(expected))).toBe(true)
  })
})
