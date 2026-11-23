import { useEffect, useId, useRef, type KeyboardEvent, type ReactNode } from 'react'

import { SecuritySettings } from '@/features/security/components/SecuritySettings'
import { useUiStore } from '@/stores/uiStore'

import { version } from '../../../../package.json'
import { useFinance } from '../state/financeContext'
import { CategorySettings } from './CategorySettings'
import { OpeningBalanceEditor } from './OpeningBalanceEditor'

const FOCUSABLE =
  'a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])'

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="rounded-card border border-soft-white/10 bg-charcoal/60 p-5 shadow-card">
      <h3 className="text-base font-semibold text-soft-white">{title}</h3>
      <div className="mt-4">{children}</div>
    </section>
  )
}

/**
 * Halaman Profil & Pengaturan (PRD 9). Dibuka dari ikon profil di header. Cakupan saat ini:
 * Saldo Awal, Kategori Transaksi, Preferensi (hanya baca), dan Tentang Aplikasi.
 */
export function ProfileScreen() {
  const { state } = useFinance()
  const closeProfile = useUiStore((store) => store.closeProfile)
  const titleId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)
  const closeRef = useRef<HTMLButtonElement>(null)

  useEffect(() => {
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null
    closeRef.current?.focus()
    // Fokus kembali ke tombol profil di header saat halaman ditutup.
    return () => opener?.focus()
  }, [])

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    // Panah di kolom teks tidak boleh memindahkan wajah (pendengar keyboard ada di MainLayout).
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') event.stopPropagation()

    if (event.key === 'Escape') {
      event.stopPropagation()
      closeProfile()
      return
    }

    if (event.key === 'Tab' && dialogRef.current) {
      const items = [...dialogRef.current.querySelectorAll<HTMLElement>(FOCUSABLE)]
      if (items.length === 0) return
      const first = items[0]
      const last = items[items.length - 1]

      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
  }

  return (
    <div
      ref={dialogRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      onKeyDown={handleKeyDown}
      data-swipe-ignore
      className="absolute inset-0 z-40 flex flex-col bg-near-black"
      style={{ paddingTop: 'env(safe-area-inset-top)' }}
    >
      <div className="flex shrink-0 items-center gap-3 border-b border-soft-white/5 px-gutter py-3">
        <button
          ref={closeRef}
          type="button"
          onClick={closeProfile}
          aria-label="Tutup"
          className="grid size-9 shrink-0 place-items-center rounded-full border border-soft-white/10 text-soft-white/80 hover:text-soft-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-soft-mint"
        >
          <span aria-hidden="true" className="text-lg leading-none">
            ×
          </span>
        </button>
        <h2 id={titleId} className="text-lg font-semibold text-soft-white">
          Profil & Pengaturan
        </h2>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-gutter pt-5"
        style={{ paddingBottom: 'calc(1.5rem + env(safe-area-inset-bottom))' }}
      >
        <div className="flex flex-col gap-4">
          {state.status === 'ready' ? (
            <>
              <Section title="Saldo Awal">
                <OpeningBalanceEditor profile={state.profile} />
              </Section>
              <Section title="Kategori Transaksi">
                <CategorySettings categories={state.categories} />
              </Section>
              <Section title="Preferensi">
                <dl className="flex flex-col gap-3 text-sm">
                  {(
                    [
                      ['Mata uang', 'IDR (Rupiah)'],
                      ['Format nominal', 'Rp1.000.000'],
                      ['Format tanggal', 'DD/MM/YYYY'],
                      ['Zona waktu', state.profile.timezone],
                    ] as const
                  ).map(([label, value]) => (
                    <div key={label} className="flex flex-col gap-0.5">
                      <dt className="text-xs text-muted-sage">{label}</dt>
                      <dd className="text-soft-white">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Section>
            </>
          ) : (
            <p className="rounded-card border border-soft-white/10 p-4 text-sm leading-relaxed text-muted-sage">
              Pengaturan keuangan tersedia setelah saldo awal diatur dan data berhasil dimuat.
            </p>
          )}
          <Section title="Keamanan">
            <SecuritySettings />
          </Section>
          <Section title="Tentang Aplikasi">
            <p className="text-sm text-soft-white">NADI</p>
            <p className="mt-1 text-xs text-muted-sage">Your Personal Management Space</p>
            <p className="mt-1 text-xs text-muted-sage">Versi {version}</p>
          </Section>
        </div>
      </div>
    </div>
  )
}
