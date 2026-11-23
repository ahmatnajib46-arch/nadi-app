import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { App } from '@/app/App'
import { AUTO_LOCK_MS, createFinanceServices, MAX_FREE_ATTEMPTS } from '@/core/services'
import { getDeviceTimeZone, zonedTimeToInstant } from '@/shared/utils/timezone'
import { useUiStore } from '@/stores/uiStore'
import { closeTestDatabases, openTestDatabase } from '@/test/testDatabase'

const PIN = '482915'
const WRONG = '730268'
type User = ReturnType<typeof userEvent.setup>

async function setup({ withPin = false } = {}) {
  const db = openTestDatabase()
  const services = createFinanceServices(db, { pinIterations: 1_000 })
  await services.profile.saveOpeningBalance({
    amount: 1_000_000,
    date: zonedTimeToInstant({ year: 2026, month: 1, day: 1 }, 12, 0, getDeviceTimeZone()),
  })
  if (withPin) await services.security.setupPin(PIN)
  return { db, services }
}

const lockTitle = () => screen.findByRole('heading', { name: 'Aplikasi terkunci' })
const pinField = () => screen.getByLabelText('PIN')

async function unlockWith(user: User, pin: string) {
  await user.type(pinField(), pin)
}

async function openProfile(user: User) {
  await screen.findByTestId('current-balance')
  await user.click(screen.getByRole('button', { name: 'Buka profil' }))
  return within(screen.getByRole('dialog', { name: 'Profil & Pengaturan' }))
}

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
  act(() => {
    document.dispatchEvent(new Event('visibilitychange'))
  })
}

beforeEach(() => {
  useUiStore.setState({ activeFace: 0, isProfileOpen: false })
})

afterEach(async () => {
  Reflect.deleteProperty(document, 'visibilityState')
  vi.restoreAllMocks()
  await closeTestDatabases()
})

describe('Pengaturan PIN di Profil', () => {
  it('tanpa PIN aplikasi langsung terbuka dan Profil menawarkan Aktifkan PIN', async () => {
    const user = userEvent.setup()
    const { services } = await setup()
    render(<App services={services} />)

    const dialog = await openProfile(user)

    expect(screen.queryByRole('heading', { name: 'Aplikasi terkunci' })).not.toBeInTheDocument()
    expect(dialog.getByText('PIN: nonaktif')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Aktifkan PIN' })).toBeInTheDocument()
    // Batas keamanan yang sebenarnya, tanpa klaim lebih kuat daripada implementasinya.
    expect(dialog.getByText('PIN melindungi akses melalui antarmuka aplikasi.')).toBeInTheDocument()
    expect(dialog.getByText(/Database lokal .* belum dienkripsi/)).toBeInTheDocument()
    expect(dialog.getByText(/Lupa PIN belum memiliki mekanisme pemulihan/)).toBeInTheDocument()
    expect(dialog.queryByText(/terkunci otomatis/)).not.toBeInTheDocument()
  })

  it('mengaktifkan PIN: tersimpan sebagai hash (bukan PIN) dan aplikasi tetap terbuka', async () => {
    const user = userEvent.setup()
    const { db, services } = await setup()
    render(<App services={services} />)
    const dialog = await openProfile(user)

    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))
    await user.type(dialog.getByLabelText('PIN baru'), PIN)
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), PIN)
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))

    expect(await dialog.findByText('PIN diaktifkan.')).toBeInTheDocument()
    expect(dialog.getByText('PIN: aktif')).toBeInTheDocument()
    expect(dialog.getByRole('button', { name: 'Ubah PIN' })).toBeInTheDocument()
    const stored = await db.security_credentials.get('pin')
    expect(stored?.hash).toHaveLength(32)
    expect(JSON.stringify(stored)).not.toContain(PIN)
  })

  it('menolak PIN yang bukan 6 digit atau ulangannya berbeda, tanpa menyimpan', async () => {
    const user = userEvent.setup()
    const { db, services } = await setup()
    render(<App services={services} />)
    const dialog = await openProfile(user)
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))

    await user.type(dialog.getByLabelText('PIN baru'), '123')
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), '123')
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('PIN harus berupa 6 digit angka.')

    await user.type(dialog.getByLabelText('PIN baru'), '456')
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), '654')
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('tidak sama')
    expect(await db.security_credentials.count()).toBe(0)
  })

  it('PIN lemah ditolak saat aktivasi dengan penjelasan, tanpa menyimpan', async () => {
    const user = userEvent.setup()
    const { db, services } = await setup()
    render(<App services={services} />)
    const dialog = await openProfile(user)
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))

    await user.type(dialog.getByLabelText('PIN baru'), '123456')
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), '123456')
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('terlalu mudah ditebak')
    expect(await db.security_credentials.count()).toBe(0)
  })

  it('PIN lemah ditolak saat mengganti PIN dan PIN lama tetap berlaku', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    render(<App services={services} />)
    await lockTitle()
    await unlockWith(user, PIN)
    const dialog = await openProfile(user)
    await user.click(dialog.getByRole('button', { name: 'Ubah PIN' }))

    await user.type(dialog.getByLabelText('PIN saat ini'), PIN)
    await user.type(dialog.getByLabelText('PIN baru'), '000000')
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), '000000')
    await user.click(dialog.getByRole('button', { name: 'Simpan PIN baru' }))

    expect(await dialog.findByRole('alert')).toHaveTextContent('terlalu mudah ditebak')
    expect(await services.security.verifyPin(PIN)).toEqual({ ok: true })
  })

  it('kolom PIN hanya menerima angka dan maksimal 6 digit', async () => {
    const user = userEvent.setup()
    const { services } = await setup()
    render(<App services={services} />)
    const dialog = await openProfile(user)
    await user.click(dialog.getByRole('button', { name: 'Aktifkan PIN' }))

    await user.type(dialog.getByLabelText('PIN baru'), '1a2b3c4567')

    expect(dialog.getByLabelText('PIN baru')).toHaveValue('123456')
  })

  it('mengubah PIN butuh PIN saat ini; setelahnya PIN lama tidak berlaku saat dibuka ulang', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    render(<App services={services} />)
    await lockTitle()
    await unlockWith(user, PIN)
    const dialog = await openProfile(user)

    await user.click(dialog.getByRole('button', { name: 'Ubah PIN' }))
    await user.type(dialog.getByLabelText('PIN saat ini'), WRONG)
    await user.type(dialog.getByLabelText('PIN baru'), '590314')
    await user.type(dialog.getByLabelText('Ulangi PIN baru'), '590314')
    await user.click(dialog.getByRole('button', { name: 'Simpan PIN baru' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('PIN saat ini salah. Sisa 4')

    await user.type(dialog.getByLabelText('PIN saat ini'), PIN)
    await user.click(dialog.getByRole('button', { name: 'Simpan PIN baru' }))
    expect(await dialog.findByText('PIN diganti.')).toBeInTheDocument()

    expect(await services.security.verifyPin(PIN)).toMatchObject({ ok: false })
    expect(await services.security.verifyPin('590314')).toEqual({ ok: true })
  })

  it('menonaktifkan PIN butuh PIN saat ini; setelahnya aplikasi tidak lagi terkunci', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    const first = render(<App services={services} />)
    await lockTitle()
    await unlockWith(user, PIN)
    const dialog = await openProfile(user)

    await user.click(dialog.getByRole('button', { name: 'Nonaktifkan PIN' }))
    await user.type(dialog.getByLabelText('PIN saat ini'), WRONG)
    await user.click(dialog.getByRole('button', { name: 'Nonaktifkan PIN' }))
    expect(await dialog.findByRole('alert')).toHaveTextContent('PIN saat ini salah')
    expect((await services.security.getStatus()).pinEnabled).toBe(true)

    await user.type(dialog.getByLabelText('PIN saat ini'), PIN)
    await user.click(dialog.getByRole('button', { name: 'Nonaktifkan PIN' }))
    expect(await dialog.findByText('PIN dinonaktifkan.')).toBeInTheDocument()

    first.unmount()
    render(<App services={services} />)
    expect(await screen.findByTestId('current-balance')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Aplikasi terkunci' })).not.toBeInTheDocument()
  })
})

describe('Layar kunci', () => {
  it('PIN aktif: aplikasi dibuka dalam keadaan terkunci dan data keuangan tidak dimuat maupun dirender', async () => {
    const { services } = await setup({ withPin: true })
    const listTransactions = vi.spyOn(services.transactions, 'listTransactions')
    const getBalance = vi.spyOn(services.balance, 'getBalance')

    render(<App services={services} />)

    expect(await lockTitle()).toBeInTheDocument()
    expect(screen.queryByTestId('current-balance')).not.toBeInTheDocument()
    expect(screen.queryByTestId('adaptive-header')).not.toBeInTheDocument()
    expect(screen.queryByRole('navigation')).not.toBeInTheDocument()
    expect(screen.getByText('Lupa PIN belum memiliki mekanisme pemulihan.')).toBeInTheDocument()
    expect(listTransactions).not.toHaveBeenCalled()
    expect(getBalance).not.toHaveBeenCalled()
  })

  it('PIN salah ditolak dengan sisa percobaan dan kolom dikosongkan; PIN benar membuka aplikasi', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    render(<App services={services} />)
    await lockTitle()

    await unlockWith(user, WRONG)

    expect(await screen.findByRole('alert')).toHaveTextContent('PIN salah. Sisa 4 percobaan')
    expect(pinField()).toHaveValue('')
    expect(screen.queryByTestId('current-balance')).not.toBeInTheDocument()

    await unlockWith(user, PIN)

    expect(await screen.findByTestId('current-balance')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Aplikasi terkunci' })).not.toBeInTheDocument()
  })

  it('kunci sementara setelah percobaan gagal berulang: kolom nonaktif dan tetap berlaku saat dibuka ulang', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    const first = render(<App services={services} />)
    await lockTitle()

    for (let i = 0; i < MAX_FREE_ATTEMPTS; i += 1) {
      await waitFor(() => expect(pinField()).toBeEnabled())
      await unlockWith(user, WRONG)
    }

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /Terlalu banyak percobaan gagal\. Coba lagi dalam 0:(29|30|31)/,
    )
    expect(pinField()).toBeDisabled()

    first.unmount()
    render(<App services={services} />)
    await lockTitle()
    expect(await screen.findByRole('alert')).toHaveTextContent(/Coba lagi dalam/)
    expect(pinField()).toBeDisabled()
  })

  it('status keamanan gagal dimuat: tetap tertutup dan bisa dicoba lagi', async () => {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    const getStatus = vi
      .spyOn(services.security, 'getStatus')
      .mockRejectedValueOnce(new Error('IndexedDB diblokir'))

    render(<App services={services} />)

    expect(await screen.findByRole('alert')).toHaveTextContent('Status keamanan tidak dapat dimuat')
    expect(screen.queryByTestId('current-balance')).not.toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Coba lagi' }))

    expect(await lockTitle()).toBeInTheDocument()
    expect(getStatus).toHaveBeenCalledTimes(2)
  })
})

describe('Auto-lock di latar belakang', () => {
  async function unlocked() {
    const user = userEvent.setup()
    const { services } = await setup({ withPin: true })
    render(<App services={services} />)
    await lockTitle()
    await unlockWith(user, PIN)
    await screen.findByTestId('current-balance')
    return { user, services }
  }

  function mockClock() {
    let now = Date.now()
    vi.spyOn(Date, 'now').mockImplementation(() => now)
    return (ms: number) => {
      now += ms
    }
  }

  it('terkunci setelah 1 menit di latar belakang; Profil yang terbuka tidak muncul lagi tanpa PIN', async () => {
    const { user } = await unlocked()
    await openProfile(user)
    const advance = mockClock()

    setVisibility('hidden')
    advance(AUTO_LOCK_MS)
    setVisibility('visible')

    expect(await lockTitle()).toBeInTheDocument()
    expect(screen.queryByTestId('current-balance')).not.toBeInTheDocument()
    expect(screen.queryByRole('dialog', { name: 'Profil & Pengaturan' })).not.toBeInTheDocument()

    await unlockWith(user, PIN)
    await screen.findByTestId('current-balance')
    expect(screen.queryByRole('dialog', { name: 'Profil & Pengaturan' })).not.toBeInTheDocument()
  })

  it('tidak terkunci bila kembali sebelum 1 menit', async () => {
    await unlocked()
    const advance = mockClock()

    setVisibility('hidden')
    advance(AUTO_LOCK_MS - 1)
    setVisibility('visible')

    expect(screen.getByTestId('current-balance')).toBeInTheDocument()
    expect(screen.queryByRole('heading', { name: 'Aplikasi terkunci' })).not.toBeInTheDocument()
  })

  it('jam perangkat yang dimundurkan saat di latar belakang dianggap mencurigakan dan mengunci', async () => {
    await unlocked()
    const advance = mockClock()

    setVisibility('hidden')
    advance(-5_000)
    setVisibility('visible')

    expect(await lockTitle()).toBeInTheDocument()
  })

  it('tanpa PIN tidak ada penguncian otomatis', async () => {
    const { services } = await setup()
    render(<App services={services} />)
    await screen.findByTestId('current-balance')
    const advance = mockClock()

    setVisibility('hidden')
    advance(AUTO_LOCK_MS * 10)
    setVisibility('visible')

    expect(screen.getByTestId('current-balance')).toBeInTheDocument()
  })
})
