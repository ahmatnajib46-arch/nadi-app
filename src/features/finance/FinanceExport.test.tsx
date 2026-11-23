import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { App } from '@/app/App'
import type { SavableFile } from '@/core/platform/file/fileSaver'
import { createFinanceServices } from '@/core/services'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { showHistoryMonth } from '@/test/historyPeriod'
import { closeTestDatabases, findCategory, openTestDatabase } from '@/test/testDatabase'

import { GENERIC_EXPORT_ERROR } from './lib/errors'

const zone = getDeviceTimeZone()
const at = (month: number, day: number, hour: number) =>
  zonedTimeToInstant({ year: 2026, month, day }, hour, 0, zone)

type User = ReturnType<typeof userEvent.setup>

async function setup({ withTransactions = true, failSave = false } = {}) {
  const saved: SavableFile[] = []
  const db = openTestDatabase()
  const services = createFinanceServices(db, {
    saveFile: async (file) => {
      if (failSave) throw new Error('disk penuh')
      saved.push(file)
    },
  })
  await services.profile.saveOpeningBalance({ amount: 1_000_000, date: at(1, 1, 12) })

  if (withTransactions) {
    const food = await findCategory(db, 'Makanan', 'expense')
    const salary = await findCategory(db, 'Gaji', 'income')
    await services.transactions.createTransaction({
      name: 'Kopi',
      amount: 25_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: at(1, 12, 9),
    })
    await services.transactions.createTransaction({
      name: 'Gaji Januari',
      amount: 5_000_000,
      type: 'income',
      categoryId: salary.id,
      transactionDate: at(1, 12, 18),
    })
    const trashed = await services.transactions.createTransaction({
      name: 'Dihapus',
      amount: 1_000,
      type: 'expense',
      categoryId: food.id,
      transactionDate: at(1, 13, 9),
    })
    await services.transactions.softDeleteTransaction(trashed.id)
  }
  return { services, saved, db }
}

async function openExport(user: User) {
  await screen.findByTestId('current-balance')
  await user.click(
    within(screen.getByRole('navigation', { name: 'Navigasi Keuangan' })).getByRole('button', {
      name: 'Keuangan',
    }),
  )
  showHistoryMonth('2026-01')
  await user.click(screen.getByRole('button', { name: 'Ekspor' }))
}

const text = (file: SavableFile) => new TextDecoder().decode(file.data)

beforeEach(() => {
  useUiStore.setState({ activeFace: 0, isProfileOpen: false })
})

afterEach(async () => {
  await closeTestDatabases()
})

describe('Ekspor dari Riwayat', () => {
  it('CSV semua transaksi: menyimpan berkas berisi transaksi aktif dan memberi tahu berhasil', async () => {
    const user = userEvent.setup()
    const { services, saved } = await setup()
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'CSV: semua transaksi' }))

    const status = await screen.findByText(/Berkas nadi-transaksi-semua-.*\.csv berhasil dibuat/)
    expect(status).toBeInTheDocument()
    expect(saved).toHaveLength(1)
    const csv = text(saved[0])
    expect(csv).toContain('Tanggal;Nama;Jenis;Kategori;Nominal;Catatan;Sumber')
    expect(csv).toContain('Kopi;Pengeluaran;Makanan;25000')
    expect(csv).toContain('Gaji Januari;Pemasukan;Gaji;5000000')
    expect(csv).not.toContain('Dihapus')
  })

  it('CSV periode dan filter mengikuti bulan yang sedang dipilih', async () => {
    const user = userEvent.setup()
    const { services, saved } = await setup()
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'CSV: periode dan filter ini' }))

    await screen.findByText('Berkas nadi-transaksi-2026-01.csv berhasil dibuat.')
    expect(text(saved[0]).split('\r\n').filter(Boolean)).toHaveLength(3)
  })

  it('PDF laporan periode: berkas PDF valid dengan ringkasan periode', async () => {
    const user = userEvent.setup()
    const { services, saved } = await setup()
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'PDF: laporan periode ini' }))

    await screen.findByText('Berkas nadi-laporan-2026-01.pdf berhasil dibuat.')
    expect(saved[0].mimeType).toBe('application/pdf')
    const pdf = new TextDecoder('latin1').decode(saved[0].data)
    expect(pdf.startsWith('%PDF-1.4')).toBe(true)
    expect(pdf).toContain('(Laporan Keuangan NADI) Tj')
    expect(pdf).toContain('(Rp5.000.000) Tj')
    expect(pdf).toContain('(Saldo Awal) Tj')
  })

  it('PDF dengan karakter yang tidak didukung: sukses disertai catatan, bukan penggantian diam-diam', async () => {
    const user = userEvent.setup()
    const { services, saved, db } = await setup()
    await services.transactions.createTransaction({
      name: 'Ramen 日本',
      amount: 1_000,
      type: 'expense',
      categoryId: (await findCategory(db, 'Makanan', 'expense')).id,
      transactionDate: at(1, 14, 9),
    })
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'PDF: laporan periode ini' }))

    expect(await screen.findByText(/Berkas nadi-laporan-2026-01.pdf berhasil dibuat/)).toBeVisible()
    expect(screen.getByText(/Sebagian karakter tidak didukung PDF/)).toBeInTheDocument()
    expect(new TextDecoder('latin1').decode(saved[0].data)).toContain('(Ramen ?) Tj')
  })

  it('PDF tanpa karakter bermasalah: tidak ada catatan tambahan', async () => {
    const user = userEvent.setup()
    const { services } = await setup()
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'PDF: laporan periode ini' }))

    await screen.findByText(/berhasil dibuat/)
    expect(screen.queryByText(/tidak didukung PDF/)).not.toBeInTheDocument()
  })

  it('periode tanpa transaksi: pesan jelas dan tidak ada berkas', async () => {
    const user = userEvent.setup()
    const { services, saved } = await setup()
    render(<App services={services} />)
    await openExport(user)
    showHistoryMonth('2025-06')

    await user.click(screen.getByRole('button', { name: 'PDF: laporan periode ini' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Tidak ada transaksi untuk diekspor pada pilihan ini.',
    )
    expect(saved).toHaveLength(0)
  })

  it('kegagalan menyimpan berkas ditampilkan sebagai pesan, bukan sukses', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ failSave: true })
    render(<App services={services} />)
    await openExport(user)

    await user.click(screen.getByRole('button', { name: 'CSV: semua transaksi' }))

    expect(await screen.findByRole('alert')).toHaveTextContent(GENERIC_EXPORT_ERROR)
    expect(screen.queryByText(/berhasil dibuat/)).not.toBeInTheDocument()
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'CSV: semua transaksi' })).toBeEnabled(),
    )
  })

  it('tombol Ekspor tidak tampil sebelum ada transaksi', async () => {
    const { services } = await setup({ withTransactions: false })
    const user = userEvent.setup()
    render(<App services={services} />)
    await screen.findByTestId('current-balance')

    await user.click(
      within(screen.getByRole('navigation', { name: 'Navigasi Keuangan' })).getByRole('button', {
        name: 'Keuangan',
      }),
    )

    expect(screen.queryByRole('button', { name: 'Ekspor' })).not.toBeInTheDocument()
  })

  it('periode tidak valid menonaktifkan ekspor periode tetapi tidak ekspor semua transaksi', async () => {
    const user = userEvent.setup()
    const { services } = await setup()
    render(<App services={services} />)
    await openExport(user)
    await user.click(screen.getByRole('button', { name: 'Pilih rentang tanggal' }))
    fireEvent.change(screen.getByLabelText('Dari tanggal'), { target: { value: '2026-02-10' } })
    fireEvent.change(screen.getByLabelText('Sampai tanggal'), { target: { value: '2026-02-01' } })

    expect(screen.getByRole('button', { name: 'PDF: laporan periode ini' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'CSV: periode dan filter ini' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'CSV: semua transaksi' })).toBeEnabled()
  })
})
