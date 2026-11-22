import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '@/app/App'
import {
  createFinanceServices,
  TransactionBeforeOpeningDateError,
  ValidationError,
} from '@/core/services'
import { getDeviceTimeZone, toDateInputValue, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { showHistoryMonth } from '@/test/historyPeriod'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

import { GENERIC_SAVE_ERROR } from './lib/errors'

type Context = Pick<ReturnType<typeof createFinanceTestContext>, 'db' | 'services'>

const deviceZone = getDeviceTimeZone()
const today = () => toDateInputValue(new Date(), deviceZone)

/** Merender App penuh dengan service nyata di atas database uji (fake-indexeddb). */
function renderApp(context: Context) {
  return render(<App services={context.services} />)
}

/** Menyiapkan profil lewat service (tanggal mulai: hari ini). */
async function withProfile(openingBalance = 1_000_000): Promise<Context> {
  const context = createFinanceTestContext()
  await context.services.profile.saveOpeningBalance({ amount: openingBalance, date: new Date() })
  return context
}

function financeNav() {
  return screen.getByRole('navigation', { name: 'Navigasi Keuangan' })
}

function openSheet(user: ReturnType<typeof userEvent.setup>) {
  return user.click(screen.getByRole('button', { name: 'Catat Transaksi' }))
}

function getDialog() {
  return screen.getByRole('dialog', { name: 'Catat transaksi' })
}

/** Sheet terbuka dengan input bahasa alami; "Isi Manual" menampilkan form manual yang sama. */
async function switchToManual(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(getDialog()).getByRole('button', { name: 'Isi Manual' }))
}

async function fillTransaction(
  user: ReturnType<typeof userEvent.setup>,
  values: { type?: 'Pemasukan' | 'Pengeluaran'; name: string; amount: string; category: string },
) {
  await switchToManual(user)
  const dialog = within(getDialog())
  if (values.type) await user.click(dialog.getByRole('radio', { name: values.type }))
  await user.type(dialog.getByLabelText('Nama transaksi'), values.name)
  await user.type(dialog.getByLabelText('Nominal'), values.amount)
  await user.selectOptions(dialog.getByLabelText('Kategori'), values.category)
}

async function submitTransaction(user: ReturnType<typeof userEvent.setup>) {
  await user.click(within(getDialog()).getByRole('button', { name: 'Simpan' }))
}

beforeEach(() => {
  useUiStore.setState({ activeFace: 0 })
})

afterEach(async () => {
  await closeTestDatabases()
  vi.restoreAllMocks()
})

describe('Setup saldo awal (first-run)', () => {
  it('menampilkan setup saldo awal saat belum ada profil dan tidak menyediakan pencatatan', async () => {
    renderApp(createFinanceTestContext())

    expect(await screen.findByRole('heading', { name: 'Atur saldo awal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Catat Transaksi' })).not.toBeInTheDocument()
    expect(screen.queryByTestId('current-balance')).not.toBeInTheDocument()
  })

  it('pengguna tidak dapat mencatat transaksi sebelum setup, juga dari tab Keuangan', async () => {
    const user = userEvent.setup()
    renderApp(createFinanceTestContext())
    await screen.findByRole('heading', { name: 'Atur saldo awal' })

    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()

    expect(screen.getByRole('heading', { name: 'Atur saldo awal' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /Catat/ })).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('menampilkan zona waktu perangkat dan tanggal hari ini sebagai nilai awal', async () => {
    renderApp(createFinanceTestContext())

    expect(await screen.findByLabelText('Zona waktu')).toHaveValue(deviceZone)
    expect(screen.getByLabelText('Tanggal mulai pencatatan')).toHaveValue(today())
  })

  it('memvalidasi isian dan menampilkan pesan yang mudah dipahami', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    renderApp(context)
    await screen.findByRole('heading', { name: 'Atur saldo awal' })

    fireEvent.change(screen.getByLabelText('Tanggal mulai pencatatan'), { target: { value: '' } })
    await user.click(screen.getByRole('button', { name: 'Mulai mencatat' }))

    expect(await screen.findByText('Isi saldo awal (boleh 0).')).toBeInTheDocument()
    expect(screen.getByText('Pilih tanggal mulai pencatatan yang valid.')).toBeInTheDocument()
    expect(screen.getByLabelText('Saldo awal')).toHaveAttribute('aria-invalid', 'true')
    expect(await context.services.profile.getProfile()).toBeUndefined()
  })

  it('berhasil: menyimpan profil, tidak membuat transaksi, lalu menampilkan Beranda', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    renderApp(context)
    await screen.findByRole('heading', { name: 'Atur saldo awal' })

    await user.type(screen.getByLabelText('Saldo awal'), '1500000')
    expect(screen.getByLabelText('Saldo awal')).toHaveValue('1.500.000')
    await user.click(screen.getByRole('button', { name: 'Mulai mencatat' }))

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp1.500.000')
    expect(screen.getByRole('heading', { name: 'Beranda' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Atur saldo awal' })).not.toBeInTheDocument()
    // Saldo awal bukan pemasukan dan tidak membuat transaksi palsu.
    expect(screen.getByTestId('month-income')).toHaveTextContent('Rp0')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp0')
    expect(await context.db.transactions.count()).toBe(0)

    const profile = await context.services.profile.getProfile()
    expect(profile).toMatchObject({ openingBalance: 1_500_000, timezone: deviceZone })
  })

  it('menyimpan zona waktu yang dipilih dan menafsirkan tanggal pada zona itu', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    renderApp(context)
    await screen.findByRole('heading', { name: 'Atur saldo awal' })

    await user.type(screen.getByLabelText('Saldo awal'), '0')
    await user.selectOptions(screen.getByLabelText('Zona waktu'), 'Asia/Jayapura')
    fireEvent.change(screen.getByLabelText('Tanggal mulai pencatatan'), {
      target: { value: '2026-01-11' },
    })
    await user.click(screen.getByRole('button', { name: 'Mulai mencatat' }))

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp0')
    const profile = await context.services.profile.getProfile()
    expect(profile?.timezone).toBe('Asia/Jayapura')
    // 11 Jan 00:00 WIT (UTC+9) = 10 Jan 15:00Z
    expect(profile?.openingBalanceDate).toEqual(new Date('2026-01-10T15:00:00Z'))
  })

  it('menampilkan error service dan tidak berpindah ke Beranda', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    vi.spyOn(context.services.profile, 'saveOpeningBalance').mockRejectedValueOnce(
      new Error('disk penuh'),
    )
    renderApp(context)
    await screen.findByRole('heading', { name: 'Atur saldo awal' })

    await user.type(screen.getByLabelText('Saldo awal'), '1000')
    await user.click(screen.getByRole('button', { name: 'Mulai mencatat' }))

    expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Atur saldo awal' })).toBeInTheDocument()
    expect(await context.services.profile.getProfile()).toBeUndefined()
  })
})

describe('Beranda dan pencatatan transaksi manual', () => {
  it('menampilkan saldo, ringkasan bulan ini, dan tombol utama pencatatan', async () => {
    renderApp(await withProfile(2_000_000))

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp2.000.000')
    expect(screen.getByRole('button', { name: 'Catat Transaksi' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Ringkasan bulan ini' })).toBeInTheDocument()
    expect(screen.getByTestId('month-net')).toHaveTextContent('Rp0')
    expect(screen.getByText(/Belum ada transaksi/)).toBeInTheDocument()
  })

  it('mencatat pengeluaran: saldo, ringkasan, dan transaksi terbaru berubah tanpa reload', async () => {
    const user = userEvent.setup()
    const context = await withProfile(1_000_000)
    renderApp(context)
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })
    await submitTransaction(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp975.000')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp25.000')
    expect(screen.getByTestId('month-income')).toHaveTextContent('Rp0')
    expect(screen.getByTestId('month-net')).toHaveTextContent('-Rp25.000')
    const latest = screen.getByRole('region', { name: 'Transaksi terbaru' })
    expect(within(latest).getByText('Kopi')).toBeInTheDocument()
    expect(within(latest).getByText(/Pengeluaran/).parentElement).toHaveTextContent('−Rp25.000')

    const [stored] = await context.db.transactions.toArray()
    expect(stored).toMatchObject({ name: 'Kopi', amount: 25_000, type: 'expense' })
  })

  it('mencatat pemasukan dengan kategori pemasukan dan memperbarui saldo serta arus kas', async () => {
    const user = userEvent.setup()
    const context = await withProfile(1_000_000)
    renderApp(context)
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await fillTransaction(user, {
      type: 'Pemasukan',
      name: 'Gaji Januari',
      amount: '5000000',
      category: 'Gaji',
    })
    await submitTransaction(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp6.000.000')
    expect(screen.getByTestId('month-income')).toHaveTextContent('Rp5.000.000')
    expect(screen.getByTestId('month-net')).toHaveTextContent('+Rp5.000.000')
  })

  it('pemasukan dan pengeluaran dicatat bergantian dan saldo tetap konsisten', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile(1_000_000))
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await fillTransaction(user, {
      type: 'Pemasukan',
      name: 'Freelance',
      amount: '750000',
      category: 'Freelance',
    })
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await openSheet(user)
    await fillTransaction(user, { name: 'Bensin', amount: '50000', category: 'Transportasi' })
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp1.700.000')
    expect(screen.getByTestId('month-income')).toHaveTextContent('Rp750.000')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp50.000')
    expect(screen.getByTestId('month-net')).toHaveTextContent('+Rp700.000')
  })

  it('hanya menawarkan kategori yang sesuai jenis transaksi dan mereset pilihan saat jenis berganti', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await switchToManual(user)
    const dialog = within(getDialog())

    const select = dialog.getByLabelText('Kategori')
    expect(within(select).getByRole('option', { name: 'Makanan' })).toBeInTheDocument()
    expect(within(select).queryByRole('option', { name: 'Gaji' })).not.toBeInTheDocument()

    await user.selectOptions(select, 'Makanan')
    await user.click(dialog.getByRole('radio', { name: 'Pemasukan' }))

    expect(select).toHaveValue('')
    expect(within(select).getByRole('option', { name: 'Gaji' })).toBeInTheDocument()
    expect(within(select).queryByRole('option', { name: 'Makanan' })).not.toBeInTheDocument()
  })

  it('memvalidasi nama, nominal, dan kategori sebelum menyimpan', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await switchToManual(user)

    await submitTransaction(user)

    const dialog = within(getDialog())
    expect(await dialog.findByText('Isi nama transaksi.')).toBeInTheDocument()
    expect(dialog.getByText('Isi nominal lebih dari nol.')).toBeInTheDocument()
    expect(dialog.getByText('Pilih kategori.')).toBeInTheDocument()
    expect(dialog.getByLabelText('Nama transaksi')).toHaveAttribute('aria-invalid', 'true')
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(0)
  })

  it('menolak nominal nol dan hanya menerima digit pada kolom nominal', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await switchToManual(user)
    const dialog = within(getDialog())

    await user.type(dialog.getByLabelText('Nominal'), 'abc0')
    expect(dialog.getByLabelText('Nominal')).toHaveValue('0')
    await user.type(dialog.getByLabelText('Nama transaksi'), 'Kopi')
    await user.selectOptions(dialog.getByLabelText('Kategori'), 'Makanan')
    await submitTransaction(user)

    expect(await dialog.findByText('Isi nominal lebih dari nol.')).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(0)
  })

  it('menolak tanggal sebelum tanggal mulai pencatatan', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    await context.services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: zonedTimeToInstant({ year: 2026, month: 1, day: 10 }, 12, 0, deviceZone),
    })
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    const dialog = within(getDialog())

    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })
    fireEvent.change(dialog.getByLabelText('Tanggal'), { target: { value: '2026-01-09' } })
    await submitTransaction(user)

    expect(
      await dialog.findByText(/tidak boleh sebelum tanggal mulai pencatatan/),
    ).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(0)
  })

  it('menyimpan tanggal dan jam yang dipilih menurut zona waktu profil', async () => {
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    await context.services.profile.saveOpeningBalance({
      amount: 0,
      date: new Date('2026-01-05T05:00:00Z'),
      timezone: 'Asia/Jakarta',
    })
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    const dialog = within(getDialog())

    await fillTransaction(user, { name: 'Makan malam', amount: '40000', category: 'Makanan' })
    fireEvent.change(dialog.getByLabelText('Tanggal'), { target: { value: '2026-01-12' } })
    fireEvent.change(dialog.getByLabelText('Jam'), { target: { value: '19:30' } })
    await submitTransaction(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const [stored] = await context.db.transactions.toArray()
    expect(stored.transactionDate).toEqual(new Date('2026-01-12T12:30:00Z')) // 19:30 WIB
  })

  it('menyimpan catatan opsional dan tidak menyimpan catatan kosong', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })
    await user.type(within(getDialog()).getByLabelText('Catatan (opsional)'), '  tanpa gula ')
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await openSheet(user)
    await fillTransaction(user, { name: 'Teh', amount: '5000', category: 'Makanan' })
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const stored = await context.db.transactions.toArray()
    expect(stored.find((tx) => tx.name === 'Kopi')?.notes).toBe('tanpa gula')
    expect(stored.find((tx) => tx.name === 'Teh')?.notes).toBeUndefined()
  })

  it('error service: sheet tetap terbuka, pesan jelas, data tidak berubah, lalu dapat diulang', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = await withProfile(1_000_000)
    vi.spyOn(context.services.transactions, 'createTransaction').mockRejectedValueOnce(
      new Error('quota penuh'),
    )
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })

    await submitTransaction(user)

    expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp1.000.000')
    expect(await context.db.transactions.count()).toBe(0)
    // Isian dipertahankan sehingga pengguna dapat mencoba lagi.
    expect(within(getDialog()).getByLabelText('Nama transaksi')).toHaveValue('Kopi')

    await submitTransaction(user)

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp975.000')
    expect(await context.db.transactions.count()).toBe(1)
  })

  it('error validasi dari service ditampilkan pada field terkait', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    vi.spyOn(context.services.transactions, 'createTransaction').mockRejectedValueOnce(
      new ValidationError('amount harus ...', 'amount'),
    )
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })

    await submitTransaction(user)

    expect(
      await within(getDialog()).findByText('Nominal harus berupa bilangan bulat rupiah.'),
    ).toBeInTheDocument()
    expect(within(getDialog()).getByLabelText('Nominal')).toHaveAttribute('aria-invalid', 'true')
  })

  it('penolakan service atas tanggal sebelum tanggal mulai ditampilkan pada kolom tanggal', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    // Pengecekan UI dilewati (service dibuat menolak) agar pemetaan error service yang teruji.
    vi.spyOn(context.services.transactions, 'createTransaction').mockRejectedValueOnce(
      new TransactionBeforeOpeningDateError(),
    )
    renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })

    await submitTransaction(user)

    const dialog = within(getDialog())
    expect(
      await dialog.findByText('Tanggal transaksi tidak boleh sebelum tanggal mulai pencatatan.'),
    ).toBeInTheDocument()
    expect(dialog.getByLabelText('Tanggal')).toHaveAttribute('aria-invalid', 'true')
    expect(await context.db.transactions.count()).toBe(0)
  })

  it('mencegah double submission dan tidak menganggap berhasil sebelum service mengonfirmasi', async () => {
    const user = userEvent.setup()
    const context = await withProfile(1_000_000)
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
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })

    const form = getDialog().querySelector('form')!
    fireEvent.submit(form)
    fireEvent.submit(form)
    fireEvent.submit(form)

    await waitFor(() =>
      expect(within(getDialog()).getByRole('button', { name: 'Menyimpan…' })).toBeDisabled(),
    )
    expect(spy).toHaveBeenCalledTimes(1)
    // Belum dikonfirmasi: sheet masih terbuka dan saldo belum berubah.
    expect(screen.getByRole('dialog')).toBeInTheDocument()
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp1.000.000')

    await act(async () => release())

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(spy).toHaveBeenCalledTimes(1)
    expect(await context.db.transactions.count()).toBe(1)
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp975.000')
  })

  it('Escape dan tombol Tutup menutup sheet tanpa menyimpan', async () => {
    const user = userEvent.setup()
    const context = await withProfile()
    renderApp(context)
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await user.keyboard('{Escape}')
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await openSheet(user)
    await user.click(within(getDialog()).getByRole('button', { name: 'Tutup' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    expect(await context.db.transactions.count()).toBe(0)
  })

  it('gestur geser di dalam sheet tidak memindahkan wajah aplikasi', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await screen.findByTestId('current-balance')
    await openSheet(user)
    const dialog = getDialog()

    fireEvent.touchStart(dialog, { touches: [{ clientX: 400, clientY: 120 }] })
    fireEvent.touchMove(dialog, { touches: [{ clientX: 100, clientY: 125 }] })
    fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: 100, clientY: 125 }] })

    expect(screen.getByRole('heading', { name: 'Beranda' })).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Progress Harian' })).not.toBeInTheDocument()
  })
})

describe('Riwayat transaksi', () => {
  async function seedHistory(): Promise<Context> {
    const context = createFinanceTestContext()
    const { services, db } = context
    await services.profile.saveOpeningBalance({
      amount: 1_000_000,
      date: zonedTimeToInstant({ year: 2026, month: 1, day: 5 }, 12, 0, deviceZone),
    })
    const food = await findCategory(db, 'Makanan', 'expense')
    const salary = await findCategory(db, 'Gaji', 'income')
    const make = (
      name: string,
      type: 'income' | 'expense',
      amount: number,
      day: number,
      hour: number,
    ) =>
      services.transactions.createTransaction({
        name,
        type,
        amount,
        categoryId: type === 'income' ? salary.id : food.id,
        transactionDate: zonedTimeToInstant({ year: 2026, month: 1, day }, hour, 0, deviceZone),
      })
    await make('Sarapan', 'expense', 15_000, 12, 8)
    await make('Gaji Januari', 'income', 5_000_000, 12, 18)
    await make('Makan siang', 'expense', 30_000, 10, 12)
    return context
  }

  async function openHistory(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByTestId('current-balance')
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()
  }

  it('mengelompokkan per tanggal dengan terbaru di atas, lengkap dengan jumlah transaksi', async () => {
    const user = userEvent.setup()
    renderApp(await seedHistory())
    await openHistory(user)

    const headings = screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent)
    expect(headings).toEqual([
      'Senin, 12 Januari 2026',
      'Sabtu, 10 Januari 2026',
      'Senin, 5 Januari 2026',
    ])
    const group = screen.getByRole('region', { name: 'Senin, 12 Januari 2026' })
    expect(within(group).getByText('2 transaksi')).toBeInTheDocument()
    // Dalam satu hari, waktu terbaru di atas.
    const rows = within(group).getAllByRole('listitem')
    expect(rows[0]).toHaveTextContent('Gaji Januari')
    expect(rows[1]).toHaveTextContent('Sarapan')
  })

  it('membedakan pemasukan dan pengeluaran secara visual dan tekstual', async () => {
    const user = userEvent.setup()
    renderApp(await seedHistory())
    await openHistory(user)

    const income = screen.getByText('Gaji Januari').closest('li')!
    const incomeAmount = within(income).getByText(/Rp5\.000\.000/)
    expect(incomeAmount).toHaveTextContent('+Rp5.000.000')
    expect(incomeAmount).toHaveClass('text-soft-mint')
    expect(within(income).getByText('Pemasukan', { exact: false })).toBeInTheDocument()

    const expense = screen.getByText('Sarapan').closest('li')!
    const expenseAmount = within(expense).getByText(/Rp15\.000/)
    expect(expenseAmount).toHaveTextContent('−Rp15.000')
    expect(expenseAmount).not.toHaveClass('text-soft-mint')
    expect(within(expense).getByText('Makanan', { exact: false })).toBeInTheDocument()
  })

  it('menampilkan Saldo Awal sebagai entri khusus, bukan pemasukan', async () => {
    const user = userEvent.setup()
    renderApp(await seedHistory())
    await openHistory(user)

    const group = screen.getByRole('region', { name: 'Senin, 5 Januari 2026' })
    const opening = within(group).getByText('Saldo Awal').closest('li')!
    expect(opening).toHaveTextContent('Rp1.000.000')
    expect(opening).toHaveTextContent('bukan pemasukan')
    expect(opening).not.toHaveTextContent('+Rp')
    expect(within(group).queryByText(/transaksi$/)).not.toBeInTheDocument()
  })

  it('menampilkan keadaan kosong dengan ajakan mencatat saat belum ada transaksi', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await openHistory(user)

    expect(screen.getByRole('heading', { name: 'Belum ada transaksi' })).toBeInTheDocument()
    expect(screen.getByText('Saldo Awal')).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Catat transaksi pertama' }))
    expect(screen.getByRole('dialog', { name: 'Catat transaksi' })).toBeInTheDocument()
  })

  it('"Lihat Semua" di Beranda membuka riwayat', async () => {
    const user = userEvent.setup()
    renderApp(await seedHistory())
    await screen.findByTestId('current-balance')

    await user.click(screen.getByRole('button', { name: 'Lihat Semua' }))
    showHistoryMonth()

    expect(screen.getByRole('heading', { name: 'Keuangan' })).toBeInTheDocument()
    expect(screen.getByRole('region', { name: 'Sabtu, 10 Januari 2026' })).toBeInTheDocument()
  })

  it('transaksi baru langsung muncul di riwayat tanpa reload', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await screen.findByTestId('current-balance')

    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))

    expect(screen.queryByRole('heading', { name: 'Belum ada transaksi' })).not.toBeInTheDocument()
    expect(screen.getByText('Kopi')).toBeInTheDocument()
    expect(screen.getByText('1 transaksi')).toBeInTheDocument()
  })
})

describe('Persistensi dan pemulihan error', () => {
  it('data tetap ada dan konsisten setelah aplikasi dimuat ulang (service baru, database sama)', async () => {
    const user = userEvent.setup()
    const context = await withProfile(1_000_000)
    const first = renderApp(context)
    await screen.findByTestId('current-balance')
    await openSheet(user)
    await fillTransaction(user, { name: 'Kopi', amount: '25000', category: 'Makanan' })
    await submitTransaction(user)
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    first.unmount()

    // Simulasi reload: instance service baru di atas database yang sama.
    render(<App services={createFinanceServices(context.db)} />)

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp975.000')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp25.000')
    expect(screen.getByText('Kopi')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Atur saldo awal' })).not.toBeInTheDocument()
  })

  it('kegagalan memuat data menampilkan pesan dan dapat dicoba lagi', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = createFinanceTestContext()
    vi.spyOn(context.services.profile, 'getProfile').mockRejectedValueOnce(new Error('db terkunci'))
    renderApp(context)

    expect(await screen.findByText(/Data keuangan tidak dapat dimuat/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Coba lagi' }))

    expect(await screen.findByRole('heading', { name: 'Atur saldo awal' })).toBeInTheDocument()
  })

  it('tab Scan tetap placeholder jujur (belum ada OCR atau input bahasa alami)', async () => {
    const user = userEvent.setup()
    renderApp(await withProfile())
    await screen.findByTestId('current-balance')

    await user.click(screen.getByRole('button', { name: 'Scan Nota' }))

    expect(screen.getByRole('heading', { name: 'Scan' })).toBeInTheDocument()
    expect(screen.getByText(/Segera hadir/)).toBeInTheDocument()
  })
})
