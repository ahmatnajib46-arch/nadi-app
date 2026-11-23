import { useMemo } from 'react'

import { createFinanceServices, type FinanceServices } from '@/core/services'
import { FinanceProvider } from '@/features/finance/state/FinanceProvider'
import { SecurityGate } from '@/features/security/components/SecurityGate'
import { SecurityProvider } from '@/features/security/state/SecurityProvider'
import { MainLayout } from '@/shell/MainLayout'

type AppProps = {
  /** Untuk pengujian: service dengan database uji. Default: service dengan database lokal NADI. */
  services?: FinanceServices
}

/**
 * Titik masuk aplikasi.
 * Seluruh komposisi shell ada di MainLayout agar file ini tetap tipis; di sini hanya
 * layanan (satu-satunya pintu ke database lokal) disediakan untuk UI. Gerbang kunci berada
 * di luar FinanceProvider agar data keuangan tidak dimuat selama aplikasi terkunci.
 */
export function App({ services }: AppProps) {
  const financeServices = useMemo(() => services ?? createFinanceServices(), [services])

  return (
    <SecurityProvider security={financeServices.security}>
      <SecurityGate>
        <FinanceProvider services={financeServices}>
          <MainLayout />
        </FinanceProvider>
      </SecurityGate>
    </SecurityProvider>
  )
}
