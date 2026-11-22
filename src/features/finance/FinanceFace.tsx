import { useCallback, useRef, useState, type ReactNode } from 'react'

import { PlaceholderCard } from '@/shared/components/PlaceholderCard'
import type { FinanceTabId } from '@/shared/constants/faces'

import { FinanceBottomNavigation } from './components/FinanceBottomNavigation'
import { SECONDARY_BUTTON_CLASS } from './components/FormField'
import { HistoryPanel } from './components/HistoryPanel'
import { HomePanel } from './components/HomePanel'
import { OpeningBalanceSetup } from './components/OpeningBalanceSetup'
import { TransactionSheet } from './components/TransactionSheet'
import { useFinance } from './state/financeContext'

const PANEL_COPY: Record<FinanceTabId, { title: string; subtitle: string }> = {
  home: { title: 'Beranda', subtitle: 'Ringkasan singkat ruang keuanganmu.' },
  scan: { title: 'Scan', subtitle: 'Pindai struk untuk mencatat lebih cepat.' },
  finance: { title: 'Keuangan', subtitle: 'Riwayat seluruh catatan keuanganmu.' },
}

/**
 * Wajah Keuangan: setup saldo awal (first-run), Beranda, Scan (placeholder), dan Riwayat.
 * Semua data berasal dari service lewat `useFinance`; komponen ini tidak menyentuh database.
 */
export function FinanceFace() {
  const { state, createTransaction, findDuplicates, reload } = useFinance()
  const [activeTab, setActiveTab] = useState<FinanceTabId>('home')
  const [sheetOpen, setSheetOpen] = useState(false)
  const triggerRef = useRef<HTMLElement | null>(null)
  const copy = PANEL_COPY[activeTab]

  const openSheet = useCallback(() => {
    triggerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null
    setSheetOpen(true)
  }, [])

  const closeSheet = useCallback(() => {
    setSheetOpen(false)
    // Mengembalikan fokus ke tombol yang membuka sheet.
    window.setTimeout(() => triggerRef.current?.focus(), 0)
  }, [])

  let content: ReactNode
  if (activeTab === 'scan') {
    content = (
      <PlaceholderCard
        icon="scan"
        title="Segera hadir"
        description="Pemindai struk sedang disiapkan dan akan tersedia pada pembaruan berikutnya."
      />
    )
  } else if (state.status === 'loading') {
    content = (
      <p role="status" className="py-8 text-center text-sm text-muted-sage">
        Memuat data keuangan…
      </p>
    )
  } else if (state.status === 'error') {
    content = (
      <section className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card">
        <h3 className="text-base font-semibold text-soft-white">Data tidak dapat dimuat</h3>
        <p role="alert" className="mt-1.5 text-sm leading-relaxed text-muted-sage">
          {state.message}
        </p>
        <button
          type="button"
          onClick={() => void reload()}
          className={`${SECONDARY_BUTTON_CLASS} mt-4`}
        >
          Coba lagi
        </button>
      </section>
    )
  } else if (state.status === 'needs-setup') {
    content = <OpeningBalanceSetup onDone={() => setActiveTab('home')} />
  } else if (activeTab === 'home') {
    content = (
      <HomePanel
        data={state}
        onRecord={openSheet}
        onOpenScan={() => setActiveTab('scan')}
        onOpenHistory={() => setActiveTab('finance')}
      />
    )
  } else {
    content = <HistoryPanel data={state} onRecord={openSheet} />
  }

  return (
    <div className="relative h-full">
      <div
        data-testid="face-scroll-finance"
        className="h-full touch-pan-y overflow-y-auto overscroll-contain"
        style={{ paddingBottom: 'calc(5.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="px-gutter pt-6">
          <p className="text-[0.625rem] font-medium uppercase tracking-[0.22em] text-muted-sage">
            Keuangan
          </p>
          <h2 className="mt-1 text-2xl font-semibold tracking-tight text-soft-white">
            {copy.title}
          </h2>
          <p className="mt-1 text-sm text-muted-sage">{copy.subtitle}</p>
          <div className="mt-5">{content}</div>
        </div>
      </div>

      <FinanceBottomNavigation activeTab={activeTab} onChange={setActiveTab} />

      {sheetOpen && state.status === 'ready' ? (
        <TransactionSheet
          profile={state.profile}
          categories={state.categories}
          onSubmit={createTransaction}
          findDuplicates={findDuplicates}
          onClose={closeSheet}
        />
      ) : null}
    </div>
  )
}
