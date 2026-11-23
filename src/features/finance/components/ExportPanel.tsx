import { useRef, useState } from 'react'

import type { HistoryFilter } from '@/core/services'

import { useFinance, type ExportRequest } from '../state/financeContext'
import { SECONDARY_BUTTON_CLASS } from './FormField'

type ExportPanelProps = {
  /** Periode dan filter Riwayat yang sedang dipakai. */
  filter: HistoryFilter
  /** Periode dapat dibaca; CSV periode/filter dan PDF membutuhkannya. */
  periodValid: boolean
}

type Status = { kind: 'success' | 'error'; message: string; notice?: string }

/**
 * Ekspor CSV dan PDF (PRD 10) dari Riwayat. Berkas dibuat oleh ExportService dari transaksi
 * aktif; komponen ini hanya memilih cakupan dan menampilkan hasilnya.
 */
export function ExportPanel({ filter, periodValid }: ExportPanelProps) {
  const { exportFile } = useFinance()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState<Status | null>(null)
  const busyRef = useRef(false)

  const run = async (request: ExportRequest) => {
    if (busyRef.current) return
    busyRef.current = true
    setBusy(true)
    setStatus(null)
    try {
      const result = await exportFile(request)
      setStatus(
        result.ok
          ? {
              kind: 'success',
              message: `Berkas ${result.filename} berhasil dibuat.`,
              notice: result.notice,
            }
          : { kind: 'error', message: result.message },
      )
    } finally {
      busyRef.current = false
      setBusy(false)
    }
  }

  const actions: Array<{ label: string; disabled: boolean; request: ExportRequest }> = [
    {
      label: 'CSV: semua transaksi',
      disabled: false,
      request: { format: 'csv', scope: { kind: 'all' } },
    },
    {
      label: 'CSV: periode dan filter ini',
      disabled: !periodValid,
      request: { format: 'csv', scope: { kind: 'filter', filter } },
    },
    {
      label: 'PDF: laporan periode ini',
      disabled: !periodValid,
      request: { format: 'pdf', period: filter.period },
    },
  ]

  return (
    <section aria-label="Ekspor" className="flex flex-col gap-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={SECONDARY_BUTTON_CLASS}
      >
        Ekspor
      </button>

      {open ? (
        <div className="flex flex-col gap-2 rounded-card border border-soft-white/10 bg-charcoal/60 p-4">
          {actions.map((action) => (
            <button
              key={action.label}
              type="button"
              disabled={busy || action.disabled}
              onClick={() => void run(action.request)}
              className={SECONDARY_BUTTON_CLASS}
            >
              {action.label}
            </button>
          ))}
          <p className="text-xs leading-relaxed text-muted-sage">
            Hanya transaksi aktif. Saldo Awal bukan transaksi dan tidak ikut dalam CSV.
          </p>
          {busy ? (
            <p role="status" className="text-xs text-muted-sage">
              Membuat berkas…
            </p>
          ) : null}
          {status ? (
            <p
              role={status.kind === 'error' ? 'alert' : 'status'}
              className="text-sm font-medium text-soft-white"
            >
              {status.message}
              {status.notice ? (
                <span className="mt-1 block text-xs font-normal text-muted-sage">
                  {status.notice}
                </span>
              ) : null}
            </p>
          ) : null}
        </div>
      ) : null}
    </section>
  )
}
