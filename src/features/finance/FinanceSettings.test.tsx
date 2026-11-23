import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { App } from '@/app/App'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

import { version } from '../../../package.json'

const deviceZone = getDeviceTimeZone()
const jan12 = (hour: number) =>
  zonedTimeToInstant({ year: 2026, month: 1, day: 12 }, hour, 0, deviceZone)

/** Saldo awal Rp1.000.000 (1 Jan 2026), transaksi Gaji Januari (+Rp5.000.000, kategori Gaji). */
async function withData() {
  const context = createFinanceTestContext(new Date())
  const { services, db } = context
  await services.profile.saveOpeningBalance({
    amount: 1_000_000,
    date: zonedTimeToInstant({ year: 2026, month: 1, day: 1 }, 12, 0, deviceZone),
  })
  const salary = await findCategory(db, 'Gaji', 'income')
  await services.transactions.createTransaction({
    name: 'Gaji Januari',
    amount: 5_000_000,
    type: 'income',
    categoryId: salary.id,
    transactionDate: jan12(18),
  })
  return context
}

const profileDialog = () => screen.getByRole('dialog', { name: 'Profil & Pengaturan' })
const group = (title: string) =>
  within(profileDialog()).getByRole('region', { name: `Kategori ${title}` })

async function openProfile(user: ReturnType<typeof userEvent.setup>) {
  await screen.findByTestId('current-balance')
  await user.click(screen.getByRole('button', { name: 'Buka profil' }))
  return within(profileDialog())
}

beforeEach(() => {
  useUiStore.setState({ activeFace: 0, isProfileOpen: false })
})

afterEach(async () => {
  await closeTestDatabases()
})

describe('Profil & Pengaturan', () => {
  it('dibuka dari ikon profil, menampilkan semua bagian, dan ditutup dengan tombol atau Escape', async () => {
    const user = userEvent.setup()
    render(<App services={(await withData()).services} />)

    const dialog = await openProfile(user)

    for (const title of ['Saldo Awal', 'Kategori Transaksi', 'Preferensi', 'Tentang Aplikasi']) {
      expect(dialog.getByRole('heading', { name: title })).toBeInTheDocument()
    }
    expect(dialog.getByText(`Versi ${version}`)).toBeInTheDocument()
    expect(dialog.getByText('DD/MM/YYYY')).toBeInTheDocument()
    expect(dialog.getByText(deviceZone)).toBeInTheDocument()

    await user.click(dialog.getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Buka profil' })).toHaveFocus()

    await user.click(screen.getByRole('button', { name: 'Buka profil' }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('sebelum saldo awal diatur hanya menampilkan pemberitahuan, tanpa pengaturan keuangan', async () => {
    const user = userEvent.setup()
    render(<App services={createFinanceTestContext().services} />)
    await screen.findByText('Atur saldo awal')

    await user.click(screen.getByRole('button', { name: 'Buka profil' }))

    const dialog = within(profileDialog())
    expect(dialog.getByText(/tersedia setelah saldo awal diatur/)).toBeInTheDocument()
    expect(dialog.queryByRole('heading', { name: 'Kategori Transaksi' })).not.toBeInTheDocument()
  })
})

describe('Pengelolaan kategori', () => {
  it('menambah kategori baru yang langsung muncul dan tersimpan', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openProfile(user)

    const expense = within(group('Pengeluaran'))
    await user.type(expense.getByLabelText('Kategori pengeluaran baru'), 'Hobi')
    await user.click(expense.getByRole('button', { name: 'Tambah' }))

    expect(await expense.findByText('Hobi')).toBeInTheDocument()
    expect(expense.getByLabelText('Kategori pengeluaran baru')).toHaveValue('')
    const stored = await context.db.categories.filter((row) => row.name === 'Hobi').toArray()
    expect(stored).toHaveLength(1)
    expect(stored[0]).toMatchObject({ type: 'expense', isActive: true, isDefault: false })
  })

  it('menampilkan pesan service saat nama kosong atau kembar, tanpa menyimpan', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openProfile(user)
    const expense = within(group('Pengeluaran'))

    await user.click(expense.getByRole('button', { name: 'Tambah' }))
    expect(await expense.findByRole('alert')).toHaveTextContent('Isi nama kategori.')

    await user.type(expense.getByLabelText('Kategori pengeluaran baru'), 'makanan')
    await user.click(expense.getByRole('button', { name: 'Tambah' }))
    expect(await expense.findByRole('alert')).toHaveTextContent('sudah ada')
    expect(await context.db.categories.count()).toBe(14)
  })

  it('mengubah nama kategori dan membatalkan dengan Escape', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openProfile(user)
    const expense = within(group('Pengeluaran'))

    await user.click(expense.getByRole('button', { name: 'Ubah nama Hiburan' }))
    await user.keyboard('{Escape}')
    expect(profileDialog()).toBeInTheDocument() // Escape hanya membatalkan edit
    expect(expense.getByText('Hiburan')).toBeInTheDocument()

    await user.click(expense.getByRole('button', { name: 'Ubah nama Hiburan' }))
    const input = expense.getByLabelText('Nama untuk Hiburan')
    await user.clear(input)
    await user.type(input, 'Rekreasi')
    await user.click(expense.getByRole('button', { name: 'Simpan' }))

    expect(await expense.findByText('Rekreasi')).toBeInTheDocument()
    expect(expense.queryByText('Hiburan')).not.toBeInTheDocument()
    const stored = await findCategory(context.db, 'Rekreasi', 'expense')
    expect(stored.isDefault).toBe(true)
  })

  it('menonaktifkan dan mengaktifkan kembali tanpa menghapus', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openProfile(user)
    const expense = within(group('Pengeluaran'))

    await user.click(expense.getByRole('button', { name: 'Nonaktifkan Hiburan' }))
    expect(await expense.findByRole('button', { name: 'Aktifkan Hiburan' })).toBeInTheDocument()
    expect(expense.getByText('(nonaktif)')).toBeInTheDocument()
    expect((await findCategory(context.db, 'Hiburan', 'expense')).isActive).toBe(false)

    await user.click(expense.getByRole('button', { name: 'Aktifkan Hiburan' }))
    expect(await expense.findByRole('button', { name: 'Nonaktifkan Hiburan' })).toBeInTheDocument()
  })

  it('menolak menonaktifkan kategori aktif terakhir dengan pesan dari service', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const incomes = await context.services.categories.listCategories({ type: 'income' })
    for (const category of incomes.slice(1)) {
      await context.services.categories.setCategoryActive(category.id, false)
    }
    render(<App services={context.services} />)
    await openProfile(user)
    const income = within(group('Pemasukan'))

    await user.click(income.getByRole('button', { name: `Nonaktifkan ${incomes[0].name}` }))

    expect(await income.findByRole('alert')).toHaveTextContent('terakhir')
    expect((await context.db.categories.get(incomes[0].id))?.isActive).toBe(true)
  })

  it('transaksi lama dengan kategori nonaktif tetap tampil dan dapat diedit tanpa error', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    const dialog = await openProfile(user)

    await user.click(within(group('Pemasukan')).getByRole('button', { name: 'Nonaktifkan Gaji' }))
    await within(group('Pemasukan')).findByRole('button', { name: 'Aktifkan Gaji' })
    await user.click(dialog.getByRole('button', { name: 'Tutup' }))

    await user.click(screen.getByRole('button', { name: /Gaji Januari/ }))
    const detail = within(screen.getByRole('dialog', { name: 'Detail transaksi' }))
    expect(detail.getByText('Gaji')).toBeInTheDocument()

    await user.click(detail.getByRole('button', { name: 'Edit' }))
    const edit = within(screen.getByRole('dialog', { name: 'Edit transaksi' }))
    expect(edit.getByLabelText('Kategori')).toHaveDisplayValue('Gaji')
    await user.clear(edit.getByLabelText('Nama transaksi'))
    await user.type(edit.getByLabelText('Nama transaksi'), 'Gaji Pokok')
    await user.click(edit.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const rows = await context.db.transactions.toArray()
    expect(rows[0]).toMatchObject({ name: 'Gaji Pokok' })
  })
})

describe('Ubah saldo awal dari Profil', () => {
  it('meminta konfirmasi, lalu menyimpan, menghitung ulang saldo, dan mencatat audit', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openProfile(user)
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp6.000.000')
    const dialog = within(profileDialog())

    await user.click(dialog.getByRole('button', { name: 'Ubah saldo awal' }))
    await user.clear(dialog.getByLabelText('Saldo awal baru'))
    await user.type(dialog.getByLabelText('Saldo awal baru'), '2000000')
    await user.click(dialog.getByRole('button', { name: 'Lanjutkan' }))

    // Belum tersimpan sebelum dikonfirmasi.
    expect(dialog.getByText(/Saldo awal akan menjadi Rp2\.000\.000/)).toBeInTheDocument()
    expect((await context.services.profile.getProfile())?.openingBalance).toBe(1_000_000)

    await user.click(dialog.getByRole('button', { name: 'Ya, ubah' }))

    await waitFor(() =>
      expect(dialog.getByTestId('opening-balance-value')).toHaveTextContent('Rp2.000.000'),
    )
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp7.000.000')
    const audit = (await context.db.audit_logs.toArray()).filter(
      (log) => log.action === 'opening_balance_changed',
    )
    expect(audit).toHaveLength(1)
    expect(audit[0].before).toMatchObject({ openingBalance: 1_000_000 })
    expect(audit[0].after).toMatchObject({ openingBalance: 2_000_000 })
  })

  it('membatalkan di langkah konfirmasi tidak mengubah apa pun', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    const dialog = await openProfile(user)

    await user.click(dialog.getByRole('button', { name: 'Ubah saldo awal' }))
    await user.clear(dialog.getByLabelText('Saldo awal baru'))
    await user.type(dialog.getByLabelText('Saldo awal baru'), '3000000')
    await user.click(dialog.getByRole('button', { name: 'Lanjutkan' }))
    await user.click(dialog.getByRole('button', { name: 'Kembali' }))
    await user.click(dialog.getByRole('button', { name: 'Batal' }))

    expect(dialog.getByTestId('opening-balance-value')).toHaveTextContent('Rp1.000.000')
    expect((await context.services.profile.getProfile())?.openingBalance).toBe(1_000_000)
    expect(
      (await context.db.audit_logs.toArray()).filter(
        (log) => log.action === 'opening_balance_changed',
      ),
    ).toHaveLength(0)
  })

  it('menolak nominal kosong sebelum konfirmasi', async () => {
    const user = userEvent.setup()
    render(<App services={(await withData()).services} />)
    const dialog = await openProfile(user)

    await user.click(dialog.getByRole('button', { name: 'Ubah saldo awal' }))
    await user.clear(dialog.getByLabelText('Saldo awal baru'))
    await user.click(dialog.getByRole('button', { name: 'Lanjutkan' }))

    expect(await dialog.findByText('Isi saldo awal (boleh 0).')).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'Ya, ubah' })).not.toBeInTheDocument()
  })
})
