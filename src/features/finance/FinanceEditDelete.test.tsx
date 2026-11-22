import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '@/app/App'
import { createFinanceServices, TrashExpiredError } from '@/core/services'
import { getDeviceTimeZone, toDateInputValue, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { showHistoryMonth } from '@/test/historyPeriod'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'

import { GENERIC_SAVE_ERROR } from './lib/errors'

type Context = Pick<ReturnType<typeof createFinanceTestContext>, 'db' | 'services'>
type User = ReturnType<typeof userEvent.setup>

const deviceZone = getDeviceTimeZone()
const DAY = 24 * 60 * 60 * 1000
const jan12 = (hour: number) =>
  zonedTimeToInstant({ year: 2026, month: 1, day: 12 }, hour, 0, deviceZone)

/**
 * Konteks dengan jam NYATA (agar batas 30 hari di UI konsisten), saldo awal Rp1.000.000
 * sejak 1 Jan 2026, serta dua transaksi: Kopi (−Rp25.000) dan Gaji (+Rp5.000.000).
 */
async function withData() {
  const context = createFinanceTestContext(new Date())
  const { services, db } = context
  await services.profile.saveOpeningBalance({
    amount: 1_000_000,
    date: zonedTimeToInstant({ year: 2026, month: 1, day: 1 }, 12, 0, deviceZone),
  })
  const food = await findCategory(db, 'Makanan', 'expense')
  const salary = await findCategory(db, 'Gaji', 'income')
  const coffee = await services.transactions.createTransaction({
    name: 'Kopi',
    amount: 25_000,
    type: 'expense',
    categoryId: food.id,
    transactionDate: jan12(9),
    notes: 'tanpa gula',
  })
  const pay = await services.transactions.createTransaction({
    name: 'Gaji Januari',
    amount: 5_000_000,
    type: 'income',
    categoryId: salary.id,
    transactionDate: jan12(18),
  })
  return { ...context, food, salary, coffee, pay }
}

function renderApp(context: Context) {
  return render(<App services={context.services} />)
}

const balance = () => screen.getByTestId('current-balance')
const detailDialog = () => screen.getByRole('dialog', { name: 'Detail transaksi' })
const editDialog = () => screen.getByRole('dialog', { name: 'Edit transaksi' })
const thisMonth = toDateInputValue(new Date(), deviceZone).slice(0, 7)
const financeNav = () => screen.getByRole('navigation', { name: 'Navigasi Keuangan' })

async function openHistory(user: User, month = '2026-01') {
  await screen.findByTestId('current-balance')
  await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
  showHistoryMonth(month)
}

async function openDetailFromHistory(user: User, name: RegExp | string, month?: string) {
  await openHistory(user, month)
  await user.click(screen.getByRole('button', { name }))
  return detailDialog()
}

async function openEdit(user: User, name: RegExp | string = /Kopi/) {
  await openDetailFromHistory(user, name)
  await user.click(within(detailDialog()).getByRole('button', { name: 'Edit' }))
  return editDialog()
}

async function deleteViaUi(user: User, name: RegExp | string = /Kopi/, month?: string) {
  await openDetailFromHistory(user, name, month)
  await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))
  await user.click(
    within(screen.getByRole('dialog', { name: 'Hapus transaksi?' })).getByRole('button', {
      name: 'Ya, hapus',
    }),
  )
  await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
}

async function openTrash(user: User) {
  await user.click(screen.getByRole('button', { name: /^Sampah/ }))
}

beforeEach(() => {
  useUiStore.setState({ activeFace: 0 })
})

afterEach(async () => {
  await closeTestDatabases()
  vi.restoreAllMocks()
})

describe('Detail transaksi (bottom sheet)', () => {
  it('menekan transaksi terbaru di Beranda membuka detail dengan nominal, nama, jenis, kategori, dan waktu', async () => {
    const user = userEvent.setup()
    renderApp(await withData())
    await screen.findByTestId('current-balance')

    await user.click(
      within(screen.getByRole('region', { name: 'Transaksi terbaru' })).getByRole('button', {
        name: /Gaji Januari/,
      }),
    )

    const dialog = within(detailDialog())
    expect(dialog.getByTestId('detail-amount')).toHaveTextContent('+Rp5.000.000')
    expect(dialog.getByText('Gaji Januari')).toBeInTheDocument()
    expect(dialog.getByText('Pemasukan')).toBeInTheDocument()
    expect(dialog.getByText('Gaji')).toBeInTheDocument()
    expect(dialog.getByText('Senin, 12 Januari 2026, 18:00')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Edit' })).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Hapus' })).toBeInTheDocument()
  })

  it('dari riwayat: menampilkan catatan jika ada', async () => {
    const user = userEvent.setup()
    renderApp(await withData())

    const dialog = within(await openDetailFromHistory(user, /Kopi/))

    expect(dialog.getByTestId('detail-amount')).toHaveTextContent('−Rp25.000')
    expect(dialog.getByText('Pengeluaran')).toBeInTheDocument()
    expect(dialog.getByText('Makanan')).toBeInTheDocument()
    expect(dialog.getByText('tanpa gula')).toBeInTheDocument()
  })

  it('dapat ditutup dengan tombol X dan Escape tanpa mengubah data', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await openDetailFromHistory(user, /Kopi/)

    await user.click(within(detailDialog()).getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: /Kopi/ }))
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(2)
  })

  it('transaksi sebelum tanggal mulai (data lama) ditandai tidak dihitung', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const legacyDate = zonedTimeToInstant({ year: 2025, month: 12, day: 20 }, 10, 0, deviceZone)
    const food = await findCategory(context.db, 'Makanan', 'expense')
    await context.db.transactions.add({
      id: 'legacy',
      name: 'Data lama',
      amount: 10_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: legacyDate,
      source: 'manual',
      createdAt: legacyDate,
      updatedAt: legacyDate,
    })
    renderApp(context)

    const dialog = within(await openDetailFromHistory(user, /Data lama/, '2025-12'))

    expect(dialog.getByText(/tidak dihitung ke saldo/)).toBeInTheDocument()
  })
})

describe('Edit transaksi', () => {
  it('memakai form yang sama dengan data awal terisi dan tombol Simpan Perubahan', async () => {
    const user = userEvent.setup()
    renderApp(await withData())

    const dialog = within(await openEdit(user))

    expect(dialog.getByLabelText('Pengeluaran')).toBeChecked()
    expect(dialog.getByLabelText('Nama transaksi')).toHaveValue('Kopi')
    expect(dialog.getByLabelText('Nominal')).toHaveValue('25.000')
    expect(dialog.getByLabelText('Kategori')).toHaveDisplayValue('Makanan')
    expect(dialog.getByLabelText('Tanggal')).toHaveValue('2026-01-12')
    expect(dialog.getByLabelText('Jam')).toHaveValue('09:00')
    expect(dialog.getByLabelText('Catatan (opsional)')).toHaveValue('tanpa gula')
    expect(dialog.getByRole('button', { name: 'Simpan Perubahan' })).toBeInTheDocument()
    // Bukan input bahasa alami / pencatatan baru.
    expect(dialog.queryByLabelText('Tulis transaksimu')).not.toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'Isi Manual' })).not.toBeInTheDocument()
  })

  it('memperbarui transaksi yang SAMA, lalu saldo dan riwayat berubah tanpa reload', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const { coffee } = context
    renderApp(context)
    await screen.findByTestId('current-balance')
    expect(balance()).toHaveTextContent('Rp5.975.000')

    const dialog = within(await openEdit(user))
    await user.clear(dialog.getByLabelText('Nama transaksi'))
    await user.type(dialog.getByLabelText('Nama transaksi'), 'Kopi susu')
    await user.clear(dialog.getByLabelText('Nominal'))
    await user.type(dialog.getByLabelText('Nominal'), '40000')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    const rows = await context.db.transactions.toArray()
    expect(rows).toHaveLength(2) // bukan record baru
    const stored = rows.find((row) => row.id === coffee.id)
    expect(stored).toMatchObject({ name: 'Kopi susu', amount: 40_000, createdAt: coffee.createdAt })
    expect(screen.getByText('Kopi susu')).toBeInTheDocument()
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument()
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp5.960.000')
    const audit = (await context.db.audit_logs.toArray()).filter(
      (log) => log.action === 'transaction_updated',
    )
    expect(audit).toHaveLength(1)
    expect(audit[0]).toMatchObject({
      entityId: coffee.id,
      after: { name: 'Kopi susu', amount: 40_000 },
    })
  })

  it('mengubah jenis dan kategori memperbarui saldo; kategori mengikuti jenis', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)

    const dialog = within(await openEdit(user))
    await user.click(dialog.getByLabelText('Pemasukan'))
    expect(dialog.getByLabelText('Kategori')).toHaveDisplayValue('Pilih kategori')
    await user.selectOptions(dialog.getByLabelText('Kategori'), 'Freelance')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp6.025.000') // 1.000.000 + 5.000.000 + 25.000
    expect((await context.db.transactions.get(context.coffee.id))?.type).toBe('income')
  })

  it('ringkasan bulan berjalan ikut diperbarui oleh edit nominal', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const food = context.food
    const today = new Date()
    const todayTx = await context.services.transactions.createTransaction({
      name: 'Makan hari ini',
      amount: 50_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: today,
    })
    renderApp(context)
    await screen.findByTestId('current-balance')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp50.000')

    await openHistory(user, thisMonth)
    await user.click(screen.getByRole('button', { name: /Makan hari ini/ }))
    await user.click(within(detailDialog()).getByRole('button', { name: 'Edit' }))
    const dialog = within(editDialog())
    await user.clear(dialog.getByLabelText('Nominal'))
    await user.type(dialog.getByLabelText('Nominal'), '75000')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp75.000')
    expect(todayTx.id).toBeTruthy()
  })

  it('tanggal dan jam yang tidak diubah dipertahankan persis (tanpa audit yang tidak perlu)', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const preciseDate = new Date(jan12(15).getTime() + 30_123)
    const food = context.food
    const precise = await context.services.transactions.createTransaction({
      name: 'Presisi',
      amount: 12_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: preciseDate,
    })
    renderApp(context)

    await openHistory(user)
    await user.click(screen.getByRole('button', { name: /Presisi/ }))
    await user.click(within(detailDialog()).getByRole('button', { name: 'Edit' }))
    const dialog = within(editDialog())
    await user.clear(dialog.getByLabelText('Nama transaksi'))
    await user.type(dialog.getByLabelText('Nama transaksi'), 'Presisi 2')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())

    const stored = await context.db.transactions.get(precise.id)
    expect(stored?.transactionDate.getTime()).toBe(preciseDate.getTime())
    const [log] = (await context.db.audit_logs.toArray()).filter(
      (row) => row.entityId === precise.id,
    )
    expect(Object.keys(log.after ?? {})).toEqual(['name'])
  })

  it('mengubah tanggal ke tanggal lain yang valid memperbarui riwayat', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)

    const dialog = within(await openEdit(user))
    fireEvent.change(dialog.getByLabelText('Tanggal'), { target: { value: '2026-01-20' } })
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByRole('region', { name: 'Selasa, 20 Januari 2026' })).toBeInTheDocument()
    expect(
      within(screen.getByRole('region', { name: 'Senin, 12 Januari 2026' })).queryByText('Kopi'),
    ).not.toBeInTheDocument()
  })

  it('catatan dapat dihapus dengan mengosongkan kolom catatan', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)

    const dialog = within(await openEdit(user))
    await user.clear(dialog.getByLabelText('Catatan (opsional)'))
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect((await context.db.transactions.get(context.coffee.id))?.notes).toBeUndefined()
  })

  describe('validasi (UI dan service) tidak mengubah data', () => {
    it('nama kosong dan nominal nol ditolak dengan pesan jelas', async () => {
      const user = userEvent.setup()
      const context = await withData()
      renderApp(context)
      const dialog = within(await openEdit(user))

      await user.clear(dialog.getByLabelText('Nama transaksi'))
      await user.clear(dialog.getByLabelText('Nominal'))
      await user.type(dialog.getByLabelText('Nominal'), '0')
      await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

      expect(await dialog.findByText('Isi nama transaksi.')).toBeInTheDocument()
      expect(dialog.getByText('Isi nominal lebih dari nol.')).toBeInTheDocument()
      const stored = await context.db.transactions.get(context.coffee.id)
      expect(stored).toMatchObject({ name: 'Kopi', amount: 25_000 })
      expect(
        await context.db.audit_logs.filter((log) => log.action === 'transaction_updated').count(),
      ).toBe(0)
    })

    it('tanggal sebelum tanggal mulai pencatatan ditolak', async () => {
      const user = userEvent.setup()
      const context = await withData()
      renderApp(context)
      const dialog = within(await openEdit(user))

      fireEvent.change(dialog.getByLabelText('Tanggal'), { target: { value: '2025-12-31' } })
      await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

      expect(
        await dialog.findByText(/tidak boleh sebelum tanggal mulai pencatatan/),
      ).toBeInTheDocument()
      expect((await context.db.transactions.get(context.coffee.id))?.transactionDate).toEqual(
        jan12(9),
      )
    })

    it('penolakan dari service (UI dilewati) ditampilkan pada kolom tanggal', async () => {
      const user = userEvent.setup()
      const context = await withData()
      renderApp(context)
      const dialog = within(await openEdit(user))
      // Mensimulasikan service menolak (mis. tanggal mulai berubah di tempat lain).
      const { TransactionBeforeOpeningDateError } = await import('@/core/services')
      vi.spyOn(context.services.transactions, 'updateTransaction').mockRejectedValueOnce(
        new TransactionBeforeOpeningDateError(),
      )

      await user.clear(dialog.getByLabelText('Nama transaksi'))
      await user.type(dialog.getByLabelText('Nama transaksi'), 'Baru')
      await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

      expect(
        await dialog.findByText('Tanggal transaksi tidak boleh sebelum tanggal mulai pencatatan.'),
      ).toBeInTheDocument()
      expect((await context.db.transactions.get(context.coffee.id))?.name).toBe('Kopi')
    })

    it('error tak terduga: sheet tetap terbuka, pesan umum, isian dipertahankan, lalu dapat diulang', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {})
      const user = userEvent.setup()
      const context = await withData()
      vi.spyOn(context.services.transactions, 'updateTransaction').mockRejectedValueOnce(
        new Error('quota penuh'),
      )
      renderApp(context)
      const dialog = within(await openEdit(user))
      await user.clear(dialog.getByLabelText('Nama transaksi'))
      await user.type(dialog.getByLabelText('Nama transaksi'), 'Kopi baru')

      await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

      expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
      expect(screen.getByRole('dialog', { name: 'Edit transaksi' })).toBeInTheDocument()
      expect(dialog.getByLabelText('Nama transaksi')).toHaveValue('Kopi baru')
      expect((await context.db.transactions.get(context.coffee.id))?.name).toBe('Kopi')

      await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))
      await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
      expect((await context.db.transactions.get(context.coffee.id))?.name).toBe('Kopi baru')
    })
  })

  it('data lama sebelum tanggal mulai dapat diedit bagian lain; kategori nonaktif tetap terpilih', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const legacyDate = zonedTimeToInstant({ year: 2025, month: 12, day: 20 }, 10, 0, deviceZone)
    const transport = await findCategory(context.db, 'Transportasi', 'expense')
    await context.db.transactions.add({
      id: 'legacy',
      name: 'Data lama',
      amount: 10_000,
      type: 'expense',
      categoryId: transport.id,
      transactionDate: legacyDate,
      source: 'manual',
      createdAt: legacyDate,
      updatedAt: legacyDate,
    })
    await context.db.categories.update(transport.id, { isActive: false })
    renderApp(context)
    await openHistory(user, '2025-12')
    await user.click(screen.getByRole('button', { name: /Data lama/ }))
    await user.click(within(detailDialog()).getByRole('button', { name: 'Edit' }))
    const dialog = within(editDialog())
    expect(dialog.getByLabelText('Kategori')).toHaveDisplayValue('Transportasi')

    await user.clear(dialog.getByLabelText('Nama transaksi'))
    await user.type(dialog.getByLabelText('Nama transaksi'), 'Data lama (revisi)')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(await context.db.transactions.get('legacy')).toMatchObject({
      name: 'Data lama (revisi)',
      transactionDate: legacyDate,
      categoryId: transport.id,
    })
  })
})

describe('Hapus transaksi (soft delete)', () => {
  it('meminta konfirmasi dan Batal tidak menghapus apa pun', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await openDetailFromHistory(user, /Kopi/)

    await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))

    const confirm = within(screen.getByRole('dialog', { name: 'Hapus transaksi?' }))
    expect(confirm.getByText(/dipindahkan ke Sampah/)).toBeInTheDocument()
    expect(confirm.getByText(/30 hari/)).toBeInTheDocument()
    await user.click(confirm.getByRole('button', { name: 'Batal' }))

    expect(screen.getByRole('dialog', { name: 'Detail transaksi' })).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(2)
    expect((await context.db.transactions.get(context.coffee.id))?.deletedAt).toBeUndefined()
  })

  it('Escape saat konfirmasi kembali ke detail, tidak menghapus', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await openDetailFromHistory(user, /Kopi/)
    await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))

    await user.keyboard('{Escape}')

    expect(screen.getByRole('dialog', { name: 'Detail transaksi' })).toBeInTheDocument()
    expect(await context.db.transactions.count()).toBe(2)
  })

  it('konfirmasi menghapus lunak: record tetap ada dengan deletedAt, keluar dari riwayat dan saldo', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await screen.findByTestId('current-balance')
    expect(balance()).toHaveTextContent('Rp5.975.000')

    await deleteViaUi(user, /Kopi/)

    const stored = await context.db.transactions.get(context.coffee.id)
    expect(stored).toBeDefined() // tidak dihapus permanen
    expect(stored?.deletedAt).toBeInstanceOf(Date)
    expect(await context.db.transactions.count()).toBe(2)
    expect(screen.queryByText('Kopi')).not.toBeInTheDocument()
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp6.000.000')
    const logs = await context.db.audit_logs
      .filter((log) => log.action === 'transaction_deleted')
      .toArray()
    expect(logs).toHaveLength(1)
  })

  it('transaksi terhapus tidak dihitung dalam ringkasan bulan berjalan maupun transaksi terbaru', async () => {
    const user = userEvent.setup()
    const context = await withData()
    await context.services.transactions.createTransaction({
      name: 'Makan hari ini',
      amount: 50_000,
      type: 'expense',
      categoryId: context.food.id,
      transactionDate: new Date(),
    })
    renderApp(context)
    await screen.findByTestId('current-balance')
    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp50.000')
    expect(
      within(screen.getByRole('region', { name: 'Transaksi terbaru' })).getByText('Makan hari ini'),
    ).toBeInTheDocument()

    await deleteViaUi(user, /Makan hari ini/, thisMonth)
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))

    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp0')
    expect(screen.getByTestId('month-net')).toHaveTextContent('Rp0')
    expect(screen.queryByText('Makan hari ini')).not.toBeInTheDocument()
  })

  it('error service saat hapus: pesan jelas, tetap di konfirmasi, data tidak berubah', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = await withData()
    vi.spyOn(context.services.transactions, 'softDeleteTransaction').mockRejectedValueOnce(
      new Error('disk penuh'),
    )
    renderApp(context)
    await openDetailFromHistory(user, /Kopi/)
    await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))

    await user.click(screen.getByRole('button', { name: 'Ya, hapus' }))

    expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
    expect(screen.getByRole('dialog', { name: 'Hapus transaksi?' })).toBeInTheDocument()
    expect((await context.db.transactions.get(context.coffee.id))?.deletedAt).toBeUndefined()
  })

  it('klik konfirmasi berulang hanya menghapus sekali', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const real = context.services.transactions.softDeleteTransaction.bind(
      context.services.transactions,
    )
    let release: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      release = resolve
    })
    const spy = vi
      .spyOn(context.services.transactions, 'softDeleteTransaction')
      .mockImplementation(async (id) => {
        await gate
        return real(id)
      })
    renderApp(context)
    await openDetailFromHistory(user, /Kopi/)
    await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))
    const confirmButton = screen.getByRole('button', { name: 'Ya, hapus' })

    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)
    fireEvent.click(confirmButton)

    await waitFor(() => expect(screen.getByRole('button', { name: 'Menghapus…' })).toBeDisabled())
    expect(spy).toHaveBeenCalledTimes(1)
    release()
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(spy).toHaveBeenCalledTimes(1)
    expect(
      await context.db.audit_logs.filter((log) => log.action === 'transaction_deleted').count(),
    ).toBe(1)
  })
})

describe('Sampah dan pulihkan transaksi', () => {
  it('menampilkan transaksi terhapus di Sampah beserta sisa hari, dan menyebut batas 30 hari', async () => {
    const user = userEvent.setup()
    renderApp(await withData())
    await deleteViaUi(user, /Kopi/)

    await openTrash(user)

    const list = screen.getByRole('list', { name: 'Transaksi di Sampah' })
    expect(within(list).getByText('Kopi')).toBeInTheDocument()
    expect(within(list).getByText(/sisa 30 hari/)).toBeInTheDocument()
    expect(screen.getByText(/selama 30 hari sejak dihapus/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Sampah (1)' })).toBeInTheDocument()
  })

  it('Sampah kosong menampilkan keadaan kosong', async () => {
    const user = userEvent.setup()
    renderApp(await withData())
    await openHistory(user)

    await openTrash(user)

    expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument()
  })

  it('Pulihkan mengembalikan transaksi ke kondisi aktif: riwayat, Beranda, dan saldo konsisten', async () => {
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await deleteViaUi(user, /Kopi/)
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp6.000.000')
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()
    await openTrash(user)

    await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument(),
    )
    const stored = await context.db.transactions.get(context.coffee.id)
    expect('deletedAt' in (stored as object)).toBe(false)
    expect(await context.db.transactions.count()).toBe(2)
    await user.click(screen.getByRole('button', { name: 'Riwayat' }))
    expect(screen.getByText('Kopi')).toBeInTheDocument()
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp5.975.000')
    const logs = await context.db.audit_logs
      .filter((log) => log.action === 'transaction_restored')
      .toArray()
    expect(logs).toHaveLength(1)
  })

  it('transaksi yang dipulihkan ikut dihitung lagi pada ringkasan bulan berjalan', async () => {
    const user = userEvent.setup()
    const context = await withData()
    await context.services.transactions.createTransaction({
      name: 'Makan hari ini',
      amount: 50_000,
      type: 'expense',
      categoryId: context.food.id,
      transactionDate: new Date(),
    })
    renderApp(context)
    await deleteViaUi(user, /Makan hari ini/, thisMonth)
    await openTrash(user)

    await user.click(screen.getByRole('button', { name: 'Pulihkan Makan hari ini' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument(),
    )
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))

    expect(screen.getByTestId('month-expense')).toHaveTextContent('Rp50.000')
  })

  describe('batas 30 hari', () => {
    async function withDeletedAgo(ms: number) {
      const context = await withData()
      const deletedAt = new Date(Date.now() - ms)
      await context.db.transactions.update(context.coffee.id, { deletedAt })
      return context
    }

    it('dihapus 29 hari lalu: masih tampil dan dapat dipulihkan', async () => {
      const user = userEvent.setup()
      const context = await withDeletedAgo(29 * DAY)
      renderApp(context)
      await openHistory(user)

      await openTrash(user)
      expect(screen.getByText(/sisa 1 hari|sisa 2 hari/)).toBeInTheDocument()
      await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))

      await waitFor(() =>
        expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument(),
      )
      expect((await context.db.transactions.get(context.coffee.id))?.deletedAt).toBeUndefined()
    })

    it('dihapus 31 hari lalu: tidak ditawarkan untuk dipulihkan', async () => {
      const user = userEvent.setup()
      const context = await withDeletedAgo(31 * DAY)
      renderApp(context)
      await openHistory(user)

      await openTrash(user)

      expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument()
      expect(screen.queryByRole('button', { name: 'Pulihkan Kopi' })).not.toBeInTheDocument()
      expect(screen.getByRole('button', { name: 'Sampah' })).toBeInTheDocument()
      // Tetap tidak dihitung dan tidak muncul di riwayat.
      await user.click(screen.getByRole('button', { name: 'Riwayat' }))
      expect(screen.queryByText('Kopi')).not.toBeInTheDocument()
    })

    it('batas terlewati antara render dan klik: service menolak dan pesan jelas tampil', async () => {
      const user = userEvent.setup()
      const context = await withDeletedAgo(29 * DAY)
      vi.spyOn(context.services.transactions, 'restoreTransaction').mockRejectedValueOnce(
        new TrashExpiredError(context.coffee.id),
      )
      renderApp(context)
      await openHistory(user)
      await openTrash(user)

      await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Batas pemulihan 30 hari sudah lewat/,
      )
      expect((await context.db.transactions.get(context.coffee.id))?.deletedAt).toBeInstanceOf(Date)
    })

    it('service menolak pemulihan nyata yang sudah lewat 30 hari (tanpa mock)', async () => {
      const user = userEvent.setup()
      const context = await withDeletedAgo(29 * DAY + 23 * 60 * 60 * 1000)
      renderApp(context)
      await openHistory(user)
      await openTrash(user)
      // Menggeser waktu service: pada saat klik, sudah > 30 hari sejak dihapus.
      const deletedAt = (await context.db.transactions.get(context.coffee.id))!.deletedAt!
      await context.db.transactions.update(context.coffee.id, {
        deletedAt: new Date(deletedAt.getTime() - 2 * 60 * 60 * 1000),
      })

      await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))

      expect(await screen.findByRole('alert')).toHaveTextContent(
        /Batas pemulihan 30 hari sudah lewat/,
      )
      expect((await context.db.transactions.get(context.coffee.id))?.deletedAt).toBeInstanceOf(Date)
    })
  })

  it('error tak terduga saat memulihkan: pesan umum, transaksi tetap di Sampah', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = await withData()
    renderApp(context)
    await deleteViaUi(user, /Kopi/)
    vi.spyOn(context.services.transactions, 'restoreTransaction').mockRejectedValueOnce(
      new Error('db terkunci'),
    )
    await openTrash(user)

    await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))

    expect(await screen.findByText(GENERIC_SAVE_ERROR)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Pulihkan Kopi' })).toBeInTheDocument()
  })
})

describe('Konsistensi dan persistensi', () => {
  it('edit → hapus → pulihkan lewat UI: saldo selalu konsisten dan data bertahan setelah dimuat ulang', async () => {
    const user = userEvent.setup()
    const context = await withData()
    const first = renderApp(context)
    await screen.findByTestId('current-balance')
    expect(balance()).toHaveTextContent('Rp5.975.000')

    // Edit: Kopi 25.000 → 100.000
    let dialog = within(await openEdit(user))
    await user.clear(dialog.getByLabelText('Nominal'))
    await user.type(dialog.getByLabelText('Nominal'), '100000')
    await user.click(dialog.getByRole('button', { name: 'Simpan Perubahan' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp5.900.000')

    // Hapus
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()
    await user.click(screen.getByRole('button', { name: /Kopi/ }))
    await user.click(within(detailDialog()).getByRole('button', { name: 'Hapus' }))
    await user.click(screen.getByRole('button', { name: 'Ya, hapus' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp6.000.000')

    // Dimuat ulang saat berada di Sampah: tetap terhapus.
    first.unmount()
    const second = render(<App services={createFinanceServices(context.db)} />)
    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp6.000.000')
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()
    await openTrash(user)
    expect(screen.getByText('Kopi')).toBeInTheDocument()

    // Pulihkan (dengan nominal hasil edit)
    await user.click(screen.getByRole('button', { name: 'Pulihkan Kopi' }))
    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument(),
    )
    await user.click(within(financeNav()).getByRole('button', { name: 'Beranda' }))
    expect(balance()).toHaveTextContent('Rp5.900.000')

    // Dimuat ulang lagi: aktif dan konsisten.
    second.unmount()
    render(<App services={createFinanceServices(context.db)} />)
    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp5.900.000')
    expect((await context.db.transactions.get(context.coffee.id))?.amount).toBe(100_000)
    dialog = within(document.body)
    expect(dialog.queryByRole('dialog')).not.toBeInTheDocument()
  })
})
