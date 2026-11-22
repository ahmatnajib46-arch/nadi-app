import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '@/app/App'
import { TRASH_RETENTION_MS } from '@/core/services'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { showHistoryMonth } from '@/test/historyPeriod'
import { closeTestDatabases, createFinanceTestContext, findCategory } from '@/test/testDatabase'
import type { Transaction } from '@/types/finance'

import { GENERIC_LOAD_ERROR } from './lib/errors'

type User = ReturnType<typeof userEvent.setup>

const deviceZone = getDeviceTimeZone()
const DAY = 24 * 60 * 60 * 1000
const jan12 = (hour: number) =>
  zonedTimeToInstant({ year: 2026, month: 1, day: 12 }, hour, 0, deviceZone)

beforeEach(() => {
  useUiStore.setState(useUiStore.getInitialState())
})

afterEach(async () => {
  vi.restoreAllMocks()
  await closeTestDatabases()
})

/** Jam NYATA (batas 30 hari di UI), saldo awal 1 Jan 2026, dan transaksi Kopi serta Gaji. */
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

type Context = Awaited<ReturnType<typeof withData>>

const financeNav = () => screen.getByRole('navigation', { name: 'Navigasi Keuangan' })
const quickDialog = () => screen.getByRole('dialog', { name: 'Detail transaksi' })
const fullDialog = () => screen.getByRole('dialog', { name: 'Detail lengkap' })

async function openFullDetail(user: User, name: RegExp | string = /Kopi/) {
  await screen.findByTestId('current-balance')
  await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
  showHistoryMonth()
  await user.click(screen.getByRole('button', { name }))
  await user.click(within(quickDialog()).getByRole('button', { name: 'Lihat Detail Lengkap' }))
  return fullDialog()
}

/** Menyimpan transaksi yang sudah dihapus `ageMs` lalu agar umur Sampah dapat dikendalikan. */
async function addTrashed(context: Context, name: string, ageMs: number): Promise<Transaction> {
  const row: Transaction = {
    id: `trash-${name}`,
    name,
    amount: 10_000,
    type: 'expense',
    categoryId: context.food.id,
    transactionDate: jan12(10),
    source: 'manual',
    createdAt: jan12(10),
    updatedAt: jan12(10),
    deletedAt: new Date(Date.now() - ageMs),
  }
  await context.db.transactions.add(row)
  return row
}

describe('Lihat Detail Lengkap (PRD 7.2)', () => {
  it('tersedia di detail ringkas dan menampilkan seluruh informasi transaksi', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user)

    expect(within(dialog).getByTestId('full-detail-amount')).toHaveTextContent('−Rp25.000')
    for (const [label, value] of [
      ['Jenis', 'Pengeluaran'],
      ['Nama', 'Kopi'],
      ['Kategori', 'Makanan'],
      ['Catatan', 'tanpa gula'],
      ['Sumber', 'Manual'],
    ]) {
      expect(within(dialog).getByText(label, { selector: 'dt' }).nextSibling).toHaveTextContent(
        value,
      )
    }
    expect(within(dialog).getByText('Tanggal dan waktu', { selector: 'dt' })).toBeInTheDocument()
    expect(within(dialog).getByText('Riwayat perubahan', { selector: 'h4' })).toBeInTheDocument()
  })

  it('pemasukan ditampilkan bertanda plus; catatan kosong ditandai strip', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user, /Gaji Januari/)

    expect(within(dialog).getByTestId('full-detail-amount')).toHaveTextContent('+Rp5.000.000')
    expect(within(dialog).getByText('Catatan', { selector: 'dt' }).nextSibling).toHaveTextContent(
      '—',
    )
  })

  it('transaksi hasil scan nota menampilkan sumbernya', async () => {
    const user = userEvent.setup()
    const context = await withData()
    await context.services.transactions.createTransaction({
      name: 'Struk Toko',
      amount: 12_000,
      type: 'expense',
      categoryId: context.food.id,
      transactionDate: jan12(12),
      source: 'receipt_scan',
    })
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user, /Struk Toko/)

    expect(within(dialog).getByText('Sumber', { selector: 'dt' }).nextSibling).toHaveTextContent(
      'Scan nota',
    )
  })

  it('transaksi tanpa perubahan: riwayat hanya berisi "Dicatat"', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user)
    const list = await within(dialog).findByRole('list', { name: 'Riwayat perubahan' })

    expect(within(list).getByText('Dicatat')).toBeInTheDocument()
    expect(within(list).queryByText('Diubah')).not.toBeInTheDocument()
  })

  it('riwayat memuat perubahan dari log audit (nilai sebelum → sesudah)', async () => {
    const user = userEvent.setup()
    const context = await withData()
    await context.services.transactions.updateTransaction(context.coffee.id, {
      name: 'Kopi susu',
      amount: 30_000,
      notes: '',
    })
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user, /Kopi susu/)
    const list = await within(dialog).findByRole('list', { name: 'Riwayat perubahan' })

    expect(within(list).getByText('Diubah')).toBeInTheDocument()
    expect(within(list).getByText('Nama: Kopi → Kopi susu')).toBeInTheDocument()
    expect(within(list).getByText('Nominal: Rp25.000 → Rp30.000')).toBeInTheDocument()
    expect(within(list).getByText('Catatan: tanpa gula → —')).toBeInTheDocument()
  })

  it('riwayat tidak memuat perubahan transaksi lain', async () => {
    const user = userEvent.setup()
    const context = await withData()
    await context.services.transactions.updateTransaction(context.pay.id, { amount: 6_000_000 })
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user, /Kopi/)
    const list = await within(dialog).findByRole('list', { name: 'Riwayat perubahan' })

    expect(within(list).queryByText('Diubah')).not.toBeInTheDocument()
    expect(within(list).queryByText(/Rp6\.000\.000/)).not.toBeInTheDocument()
  })

  it('riwayat hapus lalu pulihkan tampil berurutan', async () => {
    const user = userEvent.setup()
    const context = await withData()
    // Jam uji dibekukan; majukan agar hapus dan pulihkan punya waktu berbeda.
    context.setNow(new Date(Date.now() + 1_000))
    await context.services.transactions.softDeleteTransaction(context.coffee.id)
    context.setNow(new Date(Date.now() + 2_000))
    await context.services.transactions.restoreTransaction(context.coffee.id)
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user)
    const list = await within(dialog).findByRole('list', { name: 'Riwayat perubahan' })

    const text = list.textContent ?? ''
    expect(text.indexOf('Dicatat')).toBeLessThan(text.indexOf('Dipindahkan ke Sampah'))
    expect(text.indexOf('Dipindahkan ke Sampah')).toBeLessThan(
      text.indexOf('Dipulihkan dari Sampah'),
    )
  })

  it('Kembali membuka lagi detail ringkas; tombol Tutup menutup semuanya', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openFullDetail(user)

    await user.click(within(fullDialog()).getByRole('button', { name: 'Kembali' }))
    expect(quickDialog()).toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Detail lengkap' })).not.toBeInTheDocument()

    await user.click(within(quickDialog()).getByRole('button', { name: 'Lihat Detail Lengkap' }))
    await user.click(within(fullDialog()).getByRole('button', { name: 'Tutup' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  })

  it('Escape kembali ke detail ringkas', async () => {
    const user = userEvent.setup()
    const context = await withData()
    render(<App services={context.services} />)
    await openFullDetail(user)

    await user.keyboard('{Escape}')

    expect(quickDialog()).toBeInTheDocument()
  })

  it('gagal memuat riwayat: pesan jelas, informasi transaksi tetap tampil, dan dapat dicoba lagi', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const user = userEvent.setup()
    const context = await withData()
    vi.spyOn(context.services.transactions, 'listTransactionHistory').mockRejectedValueOnce(
      new Error('db terkunci'),
    )
    render(<App services={context.services} />)

    const dialog = await openFullDetail(user)

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(GENERIC_LOAD_ERROR)
    expect(within(dialog).getByTestId('full-detail-amount')).toHaveTextContent('−Rp25.000')

    await user.click(within(dialog).getByRole('button', { name: 'Coba lagi' }))

    expect(await within(dialog).findByRole('list', { name: 'Riwayat perubahan' })).toBeVisible()
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument()
  })
})

describe('Penghapusan permanen saat aplikasi aktif', () => {
  const openTrashTab = async (user: User) => {
    await screen.findByTestId('current-balance')
    await user.click(within(financeNav()).getByRole('button', { name: 'Keuangan' }))
    showHistoryMonth()
    await user.click(screen.getByRole('button', { name: /^Sampah/ }))
  }

  it('saat aplikasi dibuka: transaksi lewat 30 hari dihapus permanen dari database', async () => {
    const context = await withData()
    const expired = await addTrashed(context, 'Kedaluwarsa', 30 * DAY + 60_000)
    const user = userEvent.setup()

    render(<App services={context.services} />)
    await openTrashTab(user)

    expect(screen.getByRole('heading', { name: 'Sampah kosong' })).toBeInTheDocument()
    await waitFor(async () => expect(await context.db.transactions.get(expired.id)).toBeUndefined())
  })

  it('transaksi yang masih dalam masa pemulihan tidak ikut terhapus dan dapat dipulihkan', async () => {
    const context = await withData()
    const young = await addTrashed(context, 'Masih Boleh', 30 * DAY - 60 * 60 * 1000)
    const user = userEvent.setup()

    render(<App services={context.services} />)
    await openTrashTab(user)

    expect(await screen.findByRole('button', { name: 'Pulihkan Masih Boleh' })).toBeInTheDocument()
    expect(await context.db.transactions.get(young.id)).toBeDefined()
  })

  it('hanya yang kedaluwarsa dibersihkan; transaksi aktif dan saldo tetap', async () => {
    const context = await withData()
    await addTrashed(context, 'Kedaluwarsa', 45 * DAY)
    await addTrashed(context, 'Baru', 2 * DAY)
    const before = await context.services.balance.getBalance()

    render(<App services={context.services} />)
    await screen.findByTestId('current-balance')

    await waitFor(async () =>
      expect(await context.db.transactions.get('trash-Kedaluwarsa')).toBeUndefined(),
    )
    expect(await context.db.transactions.get('trash-Baru')).toBeDefined()
    expect(await context.db.transactions.get(context.coffee.id)).toBeDefined()
    expect(await context.db.transactions.get(context.pay.id)).toBeDefined()
    expect(await context.services.balance.getBalance()).toEqual(before)
    expect(screen.getByTestId('current-balance')).toHaveTextContent('Rp5.975.000')
  })

  it('log audit transaksi yang dihapus permanen ikut dibersihkan saat aplikasi dibuka', async () => {
    const context = await withData()
    const expired = await addTrashed(context, 'Kedaluwarsa', 40 * DAY)
    await context.db.audit_logs.add({
      id: 'audit-expired',
      entityType: 'transaction',
      entityId: expired.id,
      action: 'transaction_deleted',
      after: { deletedAt: expired.deletedAt },
      createdAt: expired.deletedAt!,
    })

    render(<App services={context.services} />)
    await screen.findByTestId('current-balance')

    await waitFor(async () =>
      expect(await context.db.audit_logs.get('audit-expired')).toBeUndefined(),
    )
  })

  it('kegagalan pembersihan tidak menghalangi aplikasi memuat data', async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {})
    const context = await withData()
    vi.spyOn(context.services.transactions, 'purgeExpiredTrash').mockRejectedValue(
      new Error('db terkunci'),
    )

    render(<App services={context.services} />)

    expect(await screen.findByTestId('current-balance')).toHaveTextContent('Rp5.975.000')
    expect(consoleError).toHaveBeenCalledWith(
      '[Finance] Gagal membersihkan Sampah:',
      expect.any(Error),
    )
  })

  it('saat aplikasi kembali aktif (visibilitychange) pembersihan dijalankan lagi', async () => {
    const context = await withData()
    render(<App services={context.services} />)
    await screen.findByTestId('current-balance')

    // Setelah aplikasi terbuka, sebuah transaksi di Sampah melewati batas 30 hari.
    const expired = await addTrashed(context, 'Basi', 31 * DAY)
    expect(await context.db.transactions.get(expired.id)).toBeDefined()

    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
    })

    await waitFor(async () => expect(await context.db.transactions.get(expired.id)).toBeUndefined())
  })

  it('saat aplikasi masuk latar belakang pembersihan tidak dijalankan', async () => {
    const context = await withData()
    render(<App services={context.services} />)
    await screen.findByTestId('current-balance')
    const spy = vi.spyOn(context.services.transactions, 'purgeExpiredTrash')
    const original = Object.getOwnPropertyDescriptor(document, 'visibilityState')
    Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true })

    try {
      await act(async () => {
        document.dispatchEvent(new Event('visibilitychange'))
      })
      expect(spy).not.toHaveBeenCalled()
    } finally {
      if (original) Object.defineProperty(document, 'visibilityState', original)
      else delete (document as unknown as Record<string, unknown>).visibilityState
    }
  })

  it('batas retensi di UI sama dengan service (30 × 24 jam)', () => {
    expect(TRASH_RETENTION_MS).toBe(30 * DAY)
  })
})
