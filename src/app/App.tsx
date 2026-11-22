import { useMemo } from 'react'

import { createFinanceServices, type FinanceServices } from '@/core/services'
import { FinanceProvider } from '@/features/finance/state/FinanceProvider'
import { MainLayout } from '@/shell/MainLayout'

type AppProps = {
  /** Untuk pengujian: service dengan database uji. Default: service dengan database lokal NADI. */
  services?: FinanceServices
}

/**
 * Titik masuk aplikasi.
 * Seluruh komposisi shell ada di MainLayout agar file ini tetap tipis; di sini hanya
 * layanan Finance (satu-satunya pintu ke database lokal) disediakan untuk UI.
 */
export function App({ services }: AppProps) {
  const financeServices = useMemo(() => services ?? createFinanceServices(), [services])

  return (
    <FinanceProvider services={financeServices}>
      <MainLayout />
    </FinanceProvider>
  )
}
