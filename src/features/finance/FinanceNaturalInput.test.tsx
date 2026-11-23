import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '@/app/App'
import { createFinanceServices } from '@/core/services'
import {
  getDeviceTimeZone,
  parseDateInputValue,
  toDateInputValue,
  toTimeInputValue,
  zonedTimeToInstant,
} from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

import { GENERIC_SAVE_ERROR } from './lib/errors'

type Context = Pick<ReturnType<typeof createFinanceTestContext>, 'db' | 'services'>
type User = ReturnType<typeof userEvent.setup>

const deviceZone = getDeviceTimeZone()
const today = () => toDateInputValue(new Date(), deviceZone)

function daysFromToday(delta: number): string {
  const [year, month, day] = today().split('-').map(Number)
  return new Date(Date.UTC(year, month - 1, day + delta)).toISOString().slice(0, 10)
}

function renderApp(context: Context) {
  return render(<App services={context.services} />)
}

/** Saldo awal Rp1.000.000 pada tanggal mulai tertentu (default awal 2026 agar transaksi lampau sah). */
async function withProfile(startDate = '2026-01-01'): Promise<Context> {
  const context = createFinanceTestContext()
  await context.services.profile.saveOpeningBalance({
    amount: 1_000_000,
    date: zonedTimeToInstant(parseDateInputValue(startDate)!, 12, 0, deviceZone),
  })
  return context
}

const getDialog = () => screen.getByRole('dialog', { name: 'Catat transaksi' })
const naturalInput = () => within(getDialog()).getByLabelText('Tulis transaksimu')

async function openSheet(user: User) {
  await screen.findByTestId('current-balance')
  await user.click(screen.getByRole('button', { name: 'Catat Transaksi' }))
}

async function writeTransaction(user: User, text: string) {
  await user.type(naturalInput(), text)
}

async function save(user: User, label: 'Simpan' | 'Tetap simpan' = 'Simpan') {
  await user.click(within(getDialog()).getByRole('button', { name: label }))
}

const field = (label: string) => within(getDialog()).getByLabelText(label)

beforeEach(() => {
  useUiStore.setState({ activeFace: 0 })
})

afterEach(async () => {
  await closeTestDatabases()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('Input bahasa alami sebagai tampilan utama', () => {
  it('Catat Transaksi membuka kolom bahasa alami yang langsung fokus, dengan contoh dan tombol Isi Manual', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    const input = naturalInput()
    expect(input).toHaveFocus()
    expect(within(getDialog()).getByText(/Contoh:/)).toBeInTheDocument()
    expect(within(getDialog()).getByRole('button', { name: 'Isi Manual' })).toBeInTheDocument()
    // Form belum tampil sebelum ada teks.
    expect(within(getDialog()).queryByLabelText('Nama transaksi')).not.toBeInTheDocument()
    expect(within(getDialog()).getByRole('button', { name: 'Simpan' })).toBeDisabled()
  })

  it('mengurai otomatis saat mengetik dan menampilkan pratinjau yang dapat dibaca', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi 25rb')

    const preview = within(getDialog()).getByRole('region', { name: 'Hasil pembacaan' })
    expect(within(preview).getByRole('radio', { name: 'Pengeluaran' })).toBeChecked()
    expect(within(preview).getByRole('radio', { name: 'Pemasukan' })).not.toBeChecked()
    expect(within(preview).getByLabelText('Nama transaksi')).toHaveValue('Beli kopi')
    expect(within(preview).getByLabelText('Nominal')).toHaveValue('25.000')
    expect(within(preview).getByLabelText('Kategori')).toHaveDisplayValue('Makanan')
    expect(within(preview).getByLabelText('Tanggal')).toHaveValue(today())
    expect(within(preview).getByText(/Periksa hasilnya/)).toBeInTheDocument()
    expect(screen.queryByTestId('parse-guidance')).not.toBeInTheDocument()
    // Belum ada penyimpanan sebelum pengguna mengonfirmasi.
    expect(await context.db.transactions.count()).toBe(0)
  })

  it('menyimpan hanya setelah konfirmasi, lalu saldo, ringkasan, dan riwayat diperbarui', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    expect(await context.db.transactions.count()).toBe(0)

    await save(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const food = await findCategory(context.db, 'Makanan', 'expense')
    const [stored] = await context.db.transactions.toArray()
    expect(stored).toMatchObject({
      name: 'Beli kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      source: 'manual',
    })
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp975.000')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp25.000')
    expect(
      within(screen.getByRole('region', { name: 'Transaksi terbaru' })).getByText('Beli kopi'),
    ).toBeInTheDocument()

    await user.click(
      within(screen.getByRole('navigation', { name: 'Navigasi Keuangan' })).getByRole('button', {
        name: 'Keuangan',
      }),
    )
    expect(screen.getByText('Beli kopi')).toBeInTheDocument()
  })

  it('pemasukan: Dapat gaji 5 juta → Pemasukan, Gaji, Rp5.000.000', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Dapat gaji 5 juta')

    expect(field('Pemasukan')).toBeChecked()
    expect(field('Nominal')).toHaveValue('5.000.000')
    expect(field('Kategori')).toHaveDisplayValue('Gaji')

    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp6.000.000')
    expect(screen.getByTestId('month-income')).toHaveTextContent('Rp5.000.000')
  })

  it.each([
    ['Makan siang 30 ribu', 'Pengeluaran', '30.000', 'Makanan'],
    ['Beli bensin 50.000', 'Pengeluaran', '50.000', 'Transportasi'],
    ['Bayar listrik 350 ribu', 'Pengeluaran', '350.000', 'Tagihan'],
    ['freelance 750k', 'Pemasukan', '750.000', 'Freelance'],
    ['gaji 1,5jt', 'Pemasukan', '1.500.000', 'Gaji'],
    ['kopi Rp 20.000', 'Pengeluaran', '20.000', 'Makanan'],
  ])('"%s" → %s, nominal %s, kategori %s', async (text, jenis, nominal, kategori) => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, text)

    expect(field(jenis)).toBeChecked()
    expect(field('Nominal')).toHaveValue(nominal)
    expect(field('Kategori')).toHaveDisplayValue(kategori)
  })

  it('tanggal yang disebutkan dipakai; jika tidak, hari ini menurut zona waktu profil', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Makan siang 30 ribu kemarin')

    expect(field('Tanggal')).toHaveValue(daysFromToday(-1))
    expect(field('Nama transaksi')).toHaveValue('Makan siang')

    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const [stored] = await context.db.transactions.toArray()
    expect(toDateInputValue(stored.transactionDate, deviceZone)).toBe(daysFromToday(-1))
  })

  it('tanggal dan jam eksplisit dibaca ke kolom tanggal dan jam', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'Makan malam 80rb 5 januari 2026 jam 7 malam')

    expect(field('Tanggal')).toHaveValue('2026-01-05')
    expect(field('Jam')).toHaveValue('19:00')
    expect(field('Nominal')).toHaveValue('80.000')
  })

  it('tanpa tanggal, jam memakai waktu saat ini', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'kopi 20rb')

    const expected = toTimeInputValue(new Date(), deviceZone)
    const [expectedHour] = expected.split(':').map(Number)
    const [actualHour] = (field('Jam') as HTMLInputElement).value.split(':').map(Number)
    expect(Math.abs(actualHour - expectedHour) % 24).toBeLessThanOrEqual(1)
  })
})

describe('Input ambigu atau tidak lengkap', () => {
  it('nominal tidak ditemukan: tidak menyimpan otomatis dan meminta pengguna melengkapi', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi')

    expect(screen.getByTestId('parse-guidance')).toHaveTextContent(/Nominal belum ditemukan/)
    await save(user)
    expect(await within(getDialog()).findByText('Isi nominal lebih dari nol.')).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(0)
    expect(screen.getByRole('dialog')).toBeInTheDocument()

    await user.type(field('Nominal'), '25000')
    expect(screen.queryByTestId('parse-guidance')).not.toBeInTheDocument()
    await save(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('angka kecil tanpa satuan tidak ditebak sebagai nominal dan dijelaskan', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi 25')

    expect(field('Nominal')).toHaveValue('')
    expect(screen.getByTestId('parse-guidance')).toHaveTextContent(
      'Angka “25” tidak jelas satuannya',
    )
  })

  it('beberapa nominal: pengguna memilih salah satu', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'beli kopi 25rb dan roti 15rb')

    expect(field('Nominal')).toHaveValue('')
    expect(screen.getByTestId('parse-guidance')).toHaveTextContent(/lebih dari satu nominal/)
    await user.click(within(getDialog()).getByRole('button', { name: 'Rp15.000' }))

    expect(field('Nominal')).toHaveValue('15.000')
    expect(screen.queryByTestId('parse-guidance')).not.toBeInTheDocument()
  })

  it('jenis ambigu: tidak menyimpan, meminta klarifikasi, lalu kategori mengikuti jenis yang dipilih', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'uang 500k')

    expect(field('Pengeluaran')).not.toBeChecked()
    expect(field('Pemasukan')).not.toBeChecked()
    expect(screen.getByTestId('parse-guidance')).toHaveTextContent(/Jenis transaksi belum jelas/)
    await save(user)
    expect(await within(getDialog()).findByText('Pilih jenis transaksi.')).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(0)

    await user.click(field('Pemasukan'))

    expect(field('Kategori')).toHaveDisplayValue('Lainnya')
    expect(screen.queryByTestId('parse-guidance')).not.toBeInTheDocument()
    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const [stored] = await context.db.transactions.toArray()
    expect(stored).toMatchObject({ type: 'income', amount: 500_000, name: 'Uang' })
  })

  it('hanya nominal: nama dan jenis diminta', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, '500k')

    const guidance = screen.getByTestId('parse-guidance')
    expect(guidance).toHaveTextContent(/Jenis transaksi belum jelas/)
    expect(guidance).toHaveTextContent(/Nama transaksi belum ada/)
  })

  it('kategori tidak ditemukan: memakai Lainnya dan memberi tahu pengguna', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'Beli pijat 100rb')

    expect(field('Kategori')).toHaveDisplayValue('Lainnya')
    expect(
      within(getDialog()).getByText(/Kategori tidak dikenali, dipakai “Lainnya”/),
    ).toBeInTheDocument()
  })

  it('Lainnya diganti nama: tetap menjadi cadangan dan catatan memakai nama barunya', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    const other = await findCategory(context.db, 'Lainnya', 'expense')
    await context.services.categories.updateCategory(other.id, { name: 'Serba-serbi' })
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli pijat 100rb')

    expect(field('Kategori')).toHaveDisplayValue('Serba-serbi')
    expect(within(getDialog()).getByText(/dipakai “Serba-serbi”/)).toBeInTheDocument()
  })

  it('Lainnya dinonaktifkan: kategori dikosongkan dan pengguna diminta memilih, lalu bisa disimpan', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    const other = await findCategory(context.db, 'Lainnya', 'expense')
    await context.services.categories.setCategoryActive(other.id, false)
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli pijat 100rb')

    expect(field('Kategori')).toHaveDisplayValue('Pilih kategori')
    expect(screen.getByTestId('parse-guidance')).toHaveTextContent(/Kategori belum dipilih/)
    expect(within(getDialog()).queryByRole('option', { name: 'Lainnya' })).not.toBeInTheDocument()

    await user.selectOptions(field('Kategori'), 'Belanja')
    await save(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const stored = await context.db.transactions.toArray()
    expect(stored).toHaveLength(1)
    expect(stored[0].categoryId).toBe((await findCategory(context.db, 'Belanja', 'expense')).id)
  })

  it('Enter tidak menyimpan dan tidak menambah baris baru', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi 25rb{Enter}')

    expect(naturalInput()).toHaveValue('Beli kopi 25rb')
    expect(await context.db.transactions.count()).toBe(0)
    expect(screen.getByRole('dialog')).toBeInTheDocument()
  })
})

describe('Koreksi hasil pratinjau', () => {
  it('nama, nominal, kategori, dan tanggal dapat dikoreksi; teks yang diketik lagi tidak menimpa koreksi', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await user.clear(field('Nama transaksi'))
    await user.type(field('Nama transaksi'), 'Kopi susu')
    await user.clear(field('Nominal'))
    await user.type(field('Nominal'), '30000')
    await user.selectOptions(field('Kategori'), 'Hiburan')
    fireEvent.change(field('Tanggal'), { target: { value: '2026-01-12' } })

    await user.type(naturalInput(), ' lagi')

    expect(field('Nama transaksi')).toHaveValue('Kopi susu')
    expect(field('Nominal')).toHaveValue('30.000')
    expect(field('Kategori')).toHaveDisplayValue('Hiburan')
    expect(field('Tanggal')).toHaveValue('2026-01-12')

    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const hiburan = await findCategory(context.db, 'Hiburan', 'expense')
    const [stored] = await context.db.transactions.toArray()
    expect(stored).toMatchObject({
      name: 'Kopi susu',
      amount: 30_000,
      categoryId: hiburan.id,
      type: 'expense',
    })
    expect(toDateInputValue(stored.transactionDate, deviceZone)).toBe('2026-01-12')
  })

  it('mengubah jenis hasil pembacaan menyesuaikan kategori dengan jenis baru', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    expect(field('Kategori')).toHaveDisplayValue('Makanan')

    await user.click(field('Pemasukan'))

    expect(field('Pemasukan')).toBeChecked()
    expect(field('Kategori')).toHaveDisplayValue('Lainnya')
    const options = within(field('Kategori'))
      .getAllByRole('option')
      .map((o) => o.textContent)
    expect(options).not.toContain('Makanan')
    expect(options).toContain('Gaji')

    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await context.db.transactions.toArray())[0]).toMatchObject({ type: 'income' })
  })

  it('kategori pilihan pengguna dipertahankan saat teks diubah selama masih sesuai jenis', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    await user.selectOptions(field('Kategori'), 'Belanja')

    await user.type(naturalInput(), ' dan teh')

    expect(field('Kategori')).toHaveDisplayValue('Belanja')
  })

  it('bidang yang belum dikoreksi mengikuti teks berikutnya', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await user.clear(naturalInput())
    await user.type(naturalInput(), 'Dapat gaji 5 juta')

    expect(field('Pemasukan')).toBeChecked()
    expect(field('Nominal')).toHaveValue('5.000.000')
    expect(field('Kategori')).toHaveDisplayValue('Gaji')
    expect(field('Nama transaksi')).toHaveValue('Dapat gaji')
  })

  it('menghapus seluruh teks mengosongkan hasil pembacaan dan menonaktifkan simpan', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await user.clear(naturalInput())

    expect(within(getDialog()).queryByLabelText('Nama transaksi')).not.toBeInTheDocument()
    expect(within(getDialog()).getByRole('button', { name: 'Simpan' })).toBeDisabled()
  })
})

describe('Peringatan transaksi ganda', () => {
  async function withExistingCoffee() {
    const context = await withProfile()
    const food = await findCategory(context.db, 'Makanan', 'expense')
    await context.services.transactions.createTransaction({
      name: 'Beli kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: new Date(Date.now() - 2 * 60_000),
    })
    return context
  }

  it('menampilkan peringatan tetapi tetap mengizinkan pengguna melanjutkan', async () => {
    const user = userEvent.setup()
    const context = await withExistingCoffee()
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi 25rb')

    const warning = await screen.findByTestId('duplicate-warning')
    expect(warning).toHaveTextContent('Mirip dengan transaksi yang sudah ada')
    expect(warning).toHaveTextContent('Beli kopi · Rp25.000')
    expect(warning).toHaveTextContent('tetap bisa menyimpannya')
    expect(await context.db.transactions.count()).toBe(1)

    await save(user, 'Tetap simpan')

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(2)
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp950.000')
  })

  it('pengguna dapat membatalkan setelah melihat peringatan', async () => {
    const user = userEvent.setup()
    const context = await withExistingCoffee()
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    await screen.findByTestId('duplicate-warning')

    await user.click(within(getDialog()).getByRole('button', { name: 'Batal' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('peringatan hilang bila nominal diubah menjadi berbeda', async () => {
    const user = userEvent.setup()
    renderApp(await withExistingCoffee())
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    await screen.findByTestId('duplicate-warning')

    await user.clear(field('Nominal'))
    await user.type(field('Nominal'), '30000')

    await waitFor(() => expect(screen.queryByTestId('duplicate-warning')).not.toBeInTheDocument())
    expect(within(getDialog()).getByRole('button', { name: 'Simpan' })).toBeInTheDocument()
  })

  it('transaksi yang berbeda tidak memicu peringatan', async () => {
    const user = userEvent.setup()
    renderApp(await withExistingCoffee())
    await openSheet(user)

    await writeTransaction(user, 'Bayar listrik 350 ribu')

    await waitFor(() => expect(field('Nominal')).toHaveValue('350.000'))
    expect(screen.queryByTestId('duplicate-warning')).not.toBeInTheDocument()
  })
})

describe('Mode manual dan kontrol sheet', () => {
  it('Isi Manual menampilkan form manual dengan nilai yang sudah terbaca, dan dapat kembali ke bahasa alami', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await user.click(within(getDialog()).getByRole('button', { name: 'Isi Manual' }))

    expect(within(getDialog()).queryByLabelText('Tulis transaksimu')).not.toBeInTheDocument()
    expect(within(getDialog()).getByRole('region', { name: 'Isi manual' })).toBeInTheDocument()
    expect(field('Nama transaksi')).toHaveValue('Beli kopi')
    expect(field('Nominal')).toHaveValue('25.000')

    await user.click(
      within(getDialog()).getByRole('button', { name: 'Tulis dengan bahasa sehari-hari' }),
    )

    expect(naturalInput()).toHaveValue('Beli kopi 25rb')
  })

  it('Isi Manual dari awal: form kosong dengan jenis Pengeluaran dan simpan manual tetap berfungsi', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)

    await user.click(within(getDialog()).getByRole('button', { name: 'Isi Manual' }))

    expect(field('Pengeluaran')).toBeChecked()
    expect(field('Nama transaksi')).toHaveValue('')
    await user.type(field('Nama transaksi'), 'Teh')
    await user.type(field('Nominal'), '5000')
    await user.selectOptions(field('Kategori'), 'Makanan')
    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('menutup sheet (Escape/Batal) tanpa menyimpan, dan sheet berikutnya mulai kosong', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(0)

    await user.click(screen.getByRole('button', { name: 'Catat Transaksi' }))
    expect(naturalInput()).toHaveValue('')
  })
})

describe('Penanganan error dan operasi lokal', () => {
  it('error service: sheet tetap terbuka, pesan jelas, isian dipertahankan, lalu dapat diulang', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = await withProfile()
    vi.spyOn(context.services.transactions, 'createTransaction').mockRejectedValueOnce(
      new Error('quota penuh'),
    )
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    await save(user)

    expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(field('Nama transaksi')).toHaveValue('Beli kopi')
    expect(await context.db.transactions.count()).toBe(0)

    await save(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('mencegah double submission pada jalur bahasa alami', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    const real = context.services.transactions.createTransaction.bind(context.services.transactions)
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const spy = vi
      .spyOn(context.services.transactions, 'createTransaction')
      .mockImplementation(async (input) => {
        await gate
        return real(input)
      })
    renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')

    const form = getDialog().querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)

    await waitFor(() =>
      expect(within(getDialog()).getByRole('button', { name: 'Menyimpan…' })).toBeDisabled(),
    )
    expect(spy).toHaveBeenCalledTimes(1)
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp1.000.000')

    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('parsing berjalan lokal: tidak ada permintaan jaringan', async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openSheet(user)

    await writeTransaction(user, 'Dapat gaji 5 juta kemarin')
    await save(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it('kategori yang dipakai berasal dari database (CategoryService), termasuk kategori yang diganti namanya', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    const food = await findCategory(context.db, 'Makanan', 'expense')
    await context.db.categories.update(food.id, { isActive: false })
    renderApp(context)
    await openSheet(user)

    await writeTransaction(user, 'Beli kopi 25rb')

    // Makanan dinonaktifkan di database → parser tidak boleh memakainya.
    expect(field('Kategori')).toHaveDisplayValue('Lainnya')
    expect(
      within(field('Kategori')).queryByRole('option', { name: 'Makanan' }),
    ).not.toBeInTheDocument()
  })

  it('persisten: transaksi dari bahasa alami tetap ada setelah aplikasi dimuat ulang', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    const first = renderApp(context)
    await openSheet(user)
    await writeTransaction(user, 'Beli kopi 25rb')
    await save(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    first.unmount()

    render(<App services={createFinanceServices(context.db)} />)

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp975.000')
    expect(screen.getByText('Beli kopi')).toBeInTheDocument()
  })
})
