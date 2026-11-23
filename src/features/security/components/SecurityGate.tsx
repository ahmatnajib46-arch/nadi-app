import type { ReactNode } from 'react'

import { SECONDARY_BUTTON_CLASS } from '@/features/finance/components/FormField'

import { useSecurity } from '../state/securityContext'
import { LockScreen } from './LockScreen'

/**
 * Gerbang kunci. Konten (anak) hanya dirender saat terbuka; saat terkunci, dimuat, atau
 * gagal memuat status, data keuangan tidak ada di DOM maupun di memori komponen.
 */
export function SecurityGate({ children }: { children: ReactNode }) {
  const { state, retry } = useSecurity()

  if (state.status === 'unlocked') return <>{children}</>
  if (state.status === 'locked') return <LockScreen />

  return (
    <main className="grid min-h-dvh place-items-center bg-near-black px-gutter text-soft-white">
      {state.status === 'loading' ? (
        <p role="status" className="text-sm text-muted-sage">
          Memuat…
        </p>
      ) : (
        <section className="w-full max-w-sm rounded-card border border-soft-white/10 bg-charcoal/60 p-6">
          <p role="alert" className="text-sm leading-relaxed">
            {state.message}
          </p>
          <button
            type="button"
            onClick={() => void retry()}
            className={`${SECONDARY_BUTTON_CLASS} mt-4`}
          >
            Coba lagi
          </button>
        </section>
      )}
    </main>
  )
}
