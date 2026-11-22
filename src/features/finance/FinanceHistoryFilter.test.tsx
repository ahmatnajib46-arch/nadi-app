import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { App } from '@/app/App'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { showHistoryMonth } from '@/test/historyPeriod'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

type User = ReturnType<typeof userEvent.setup>

const zone = getDeviceTimeZone()
const at = (month: number, day: number, hour: number) =>
  zonedTimeToInstant({ year: 2026, month, day }, hour, 0, zone)

/**
 * Saldo awal Rp1.000.000 sejak 5 Jan 2026, lima transaksi aktif (Jan–Feb 2026) dan satu
 * transaksi yang sudah dihapus. Bulan berjalan (jam nyata) tidak memuat satu pun.
 */
async function seed() {
  const context = createFinanceTestContext()
  const { services, db } = context
  await services.profile.saveOpeningBalance({ amount: 1_000_000, date: at(1, 5, 12) })
  const food = await findCategory(db, 'Makanan', 'expense')
  const transport = await findCategory(db, 'Transportasi', 'expense')
  const salary = await findCategory(db, 'Gaji', 'income')
  const make = (
    name: string,
    categoryId: string,
    type: 'income' | 'expense',
    amount: number,
    transactionDate: Date,
    notes?: string,
  ) =>
    services.transactions.createTransaction({
      name,
      categoryId,
      type,
      amount,
      transactionDate,
      ...(notes ? { notes } : {}),
    })

  await make('Sarapan', food.id, 'expense', 15_000, at(1, 12, 8), 'nasi uduk')
  await make('Gaji Januari', salary.id, 'income', 5_000_000, at(1, 12, 18))
  await make('Makan siang', food.id, 'expense', 30_000, at(1, 10, 12))
  await make('Ojek online', transport.id, 'expense', 20_000, at(1, 20, 9))
  await make('Kopi Februari', food.id, 'expense', 25_000, at(2, 3, 10))
  const removed = await make('Makan terhapus', food.id, 'expense', 99_000, at(1, 11, 10))
  await services.transactions.softDeleteTransaction(removed.id)
  return context
}

async function openHistory(user: User, month: string | null = '2026-01') {
  await screen.findByTestId('current-balance')
  await user.click(
    within(screen.getByRole('navigation', { name: 'Navigasi Keuangan' })).getByRole('button', {
      name: 'Keuangan',
    }),
  )
  if (month) showHistoryMonth(month)
}

const type = (label: 'Semua' | 'Pemasukan' | 'Pengeluaran') =>
  within(screen.getByRole('group', { name: 'Filter jenis' })).getByRole('button', { name: label })
const category = () => screen.getByLabelText('Filter kategori')
const searchButton = () => screen.getByRole('button', { name: 'Cari transaksi' })
const searchBox = () => screen.getByRole('searchbox', { name: 'Cari transaksi' })
const notFound = () => screen.queryByRole('heading', { name: 'Transaksi tidak ditemukan' })

async function search(user: User, query: string) {
  if (!screen.queryByRole('searchbox')) await user.click(searchButton())
  await user.clear(searchBox())
  await user.type(searchBox(), query)
}

const groupHeadings = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)

beforeEach(() => {
  useUiStore.setState({ activeFace: 0 })
})

afterEach(async () => {
  await closeTestDatabases()
})

describe('Riwayat: periode', () => {
  it('default bulan berjalan; transaksi bulan lain tidak tampil dan pesan kosong muncul', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user, null)

    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(notFound()).toBeInTheDocument()
    expect(screen.getByText('Belum ada transaksi pada periode ini.')).toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()
  })

  it('memilih bulan dan tahun menampilkan transaksinya; terbaru di atas; Saldo Awal di tanggalnya', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    expect(groupHeadings()).toEqual([
      'Selasa, 20 Januari 2026',
      'Senin, 12 Januari 2026',
      'Sabtu, 10 Januari 2026',
      'Senin, 5 Januari 2026',
    ])
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
    expect(screen.queryByText('Kopi Februari')).not.toBeInTheDocument()
  })

  it('tombol bulan berikutnya/sebelumnya berpindah bulan; Saldo Awal hanya di bulan mulainya', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(screen.getByRole('button', { name: 'Bulan berikutnya' }))
    expect(screen.getByLabelText('Pilih bulan dan tahun')).toHaveValue('2026-02')
    expect(screen.getByText('Kopi Februari')).toBeInTheDocument()
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Bulan sebelumnya' }))
    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
  })

  it('rentang tanggal khusus: kedua ujung termasuk; Saldo Awal ikut bila tanggalnya dalam rentang', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(screen.getByRole('button', { name: 'Pilih rentang tanggal' }))
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-01-12' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-02-03' } })

    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.getByText('Ojek online')).toBeInTheDocument()
    expect(screen.getByText('Kopi Februari')).toBeInTheDocument()
    expect(screen.queryByText('Makan siang')).not.toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()

    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-01-05' } })
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
    expect(screen.getByText('Makan siang')).toBeInTheDocument()
  })

  it('rentang terbalik menampilkan pesan, bukan daftar atau pesan "tidak ditemukan"', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(screen.getByRole('button', { name: 'Pilih rentang tanggal' }))
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-01-25' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-01-02' } })

    expect(screen.getByRole('alert')).toHaveTextContent(/tanggal mulai tidak boleh setelah/)
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(notFound()).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Pilih per bulan' }))
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Pilih bulan dan tahun')).toHaveValue('2026-01')
  })
})

describe('Riwayat: filter jenis dan kategori', () => {
  it('filter jenis pemasukan dan pengeluaran; Saldo Awal disembunyikan saat difilter', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(type('Pemasukan'))
    expect(type('Pemasukan')).toHaveAttribute('aria-pressed', 'true')
    expect(screen.getByText('Gaji Januari')).toBeInTheDocument()
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()

    await user.click(type('Pengeluaran'))
    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.queryByText('Gaji Januari')).not.toBeInTheDocument()

    await user.click(type('Semua'))
    expect(screen.getByText('Gaji Januari')).toBeInTheDocument()
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
  })

  it('filter kategori; pilihan kategori mengikuti jenis dan direset bila tidak cocok', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.selectOptions(category(), 'Makanan')
    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.getByText('Makan siang')).toBeInTheDocument()
    expect(screen.queryByText('Ojek online')).not.toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()

    // Memilih jenis pemasukan: kategori pengeluaran tidak cocok, filter kategori ikut direset.
    await user.click(type('Pemasukan'))
    expect(category()).toHaveValue('all')
    expect(within(category()).queryByRole('option', { name: 'Makanan' })).not.toBeInTheDocument()
    expect(screen.getByText('Gaji Januari')).toBeInTheDocument()
  })

  it('jenis + kategori yang tidak punya transaksi pada periode itu: pesan tidak ditemukan', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.selectOptions(category(), 'Transportasi')
    await user.click(screen.getByRole('button', { name: 'Bulan berikutnya' }))

    expect(notFound()).toBeInTheDocument()
    expect(
      screen.getByText(
        'Tidak ada transaksi yang cocok dengan pencarian atau filter pada periode ini.',
      ),
    ).toBeInTheDocument()
  })
})

describe('Riwayat: pencarian', () => {
  it('mencari berdasarkan nama, kategori, catatan, dan nominal', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'siang')
    expect(screen.getByText('Makan siang')).toBeInTheDocument()
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()

    await search(user, 'transportasi')
    expect(screen.getByText('Ojek online')).toBeInTheDocument()
    expect(screen.queryByText('Makan siang')).not.toBeInTheDocument()

    await search(user, 'UDUK')
    expect(screen.getByText('Sarapan')).toBeInTheDocument()

    await search(user, 'Rp 5.000.000')
    expect(screen.getByText('Gaji Januari')).toBeInTheDocument()
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
  })

  it('pencarian + filter jenis + kategori + periode dipakai bersamaan', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'makan')
    // "makan" cocok dengan nama (Makan siang) dan kategori Makanan: Sarapan, Makan siang.
    expect(screen.getByText('Makan siang')).toBeInTheDocument()
    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.queryByText('Ojek online')).not.toBeInTheDocument()

    await user.click(type('Pengeluaran'))
    await user.selectOptions(category(), 'Makanan')
    expect(screen.getByText('Makan siang')).toBeInTheDocument()

    await search(user, 'siang')
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(screen.getByText('Makan siang')).toBeInTheDocument()

    await user.click(type('Pemasukan'))
    expect(notFound()).toBeInTheDocument()
  })

  it('hasil kosong: pesan tidak ditemukan; mengubah kata kunci memulihkan daftar', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'tidak-ada-yang-cocok')
    expect(notFound()).toBeInTheDocument()
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(screen.queryByText('Saldo Awal')).not.toBeInTheDocument()

    await search(user, 'ojek')
    expect(notFound()).not.toBeInTheDocument()
    expect(screen.getByText('Ojek online')).toBeInTheDocument()
  })

  it('transaksi yang dihapus tidak ditemukan lewat pencarian maupun daftar', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    expect(screen.queryByText('Makan terhapus')).not.toBeInTheDocument()
    await search(user, 'terhapus')
    expect(notFound()).toBeInTheDocument()
  })

  it('menutup kolom pencarian mengosongkan kata kunci', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'ojek')
    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()

    await user.click(searchButton())
    expect(screen.queryByRole('searchbox')).not.toBeInTheDocument()
    expect(screen.getByText('Sarapan')).toBeInTheDocument()
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
  })

  it('hasil pencarian tetap dikelompokkan per tanggal, terbaru di atas', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'a')
    // Saldo Awal (5 Jan) tidak ikut karena sedang mencari.
    expect(groupHeadings()).toEqual([
      'Selasa, 20 Januari 2026',
      'Senin, 12 Januari 2026',
      'Sabtu, 10 Januari 2026',
    ])
  })
})

describe('Riwayat: tanpa transaksi', () => {
  it('menampilkan ajakan mencatat tanpa kontrol filter', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    await context.services.profile.saveOpeningBalance({ amount: 1_000_000, date: new Date() })
    render(<App services={context.services} />)
    await openHistory(user, null)

    expect(screen.getByRole('heading', { name: 'Belum ada transaksi' })).toBeInTheDocument()
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()
    expect(screen.queryByLabelText('Filter kategori')).not.toBeInTheDocument()
    expect(notFound()).not.toBeInTheDocument()
  })
})

describe('Riwayat: ringkasan periode', () => {
  const income = () => screen.getByTestId('period-income')
  const expense = () => screen.getByTestId('period-expense')
  const net = () => screen.getByTestId('period-net')

  it('menampilkan pemasukan, pengeluaran, dan selisih periode; transaksi terhapus dan Saldo Awal tidak ikut', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    expect(income()).toHaveTextContent('Rp5.000.000')
    expect(expense()).toHaveTextContent('Rp65.000')
    expect(net()).toHaveTextContent('+Rp4.935.000')
  })

  it('berubah mengikuti periode: bulan lain dan rentang khusus', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(screen.getByRole('button', { name: 'Bulan berikutnya' }))
    expect(income()).toHaveTextContent('Rp0')
    expect(expense()).toHaveTextContent('Rp25.000')
    expect(net()).toHaveTextContent('-Rp25.000')

    await user.click(screen.getByRole('button', { name: 'Pilih rentang tanggal' }))
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-01-12' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-01-12' } })
    expect(income()).toHaveTextContent('Rp5.000.000')
    expect(expense()).toHaveTextContent('Rp15.000')
    expect(net()).toHaveTextContent('+Rp4.985.000')
  })

  it('tidak berubah oleh pencarian atau filter, hanya oleh periode', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await search(user, 'ojek')
    await user.click(type('Pengeluaran'))
    await user.selectOptions(category(), 'Transportasi')

    expect(screen.queryByText('Sarapan')).not.toBeInTheDocument()
    expect(income()).toHaveTextContent('Rp5.000.000')
    expect(expense()).toHaveTextContent('Rp65.000')
  })

  it('periode tanpa transaksi: semuanya Rp0', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user, null)

    expect(notFound()).toBeInTheDocument()
    expect(income()).toHaveTextContent('Rp0')
    expect(expense()).toHaveTextContent('Rp0')
    expect(net()).toHaveTextContent('Rp0')
    expect(net()).not.toHaveTextContent('+')
  })

  it('periode tidak valid: ringkasan disembunyikan, pesan kesalahan tampil', async () => {
    const user = userEvent.setup()
    render(<App services={(await seed()).services} />)
    await openHistory(user)

    await user.click(screen.getByRole('button', { name: 'Pilih rentang tanggal' }))
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-01-25' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-01-02' } })

    expect(screen.queryByTestId('period-income')).not.toBeInTheDocument()
    expect(screen.getByRole('alert')).toBeInTheDocument()
  })

  it('belum ada transaksi sama sekali: tidak ada ringkasan periode', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    await context.services.profile.saveOpeningBalance({ amount: 1_000_000, date: new Date() })
    render(<App services={context.services} />)
    await openHistory(user, null)

    expect(screen.queryByTestId('period-income')).not.toBeInTheDocument()
  })
})
