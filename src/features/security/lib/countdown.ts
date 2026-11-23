import { useEffect, useState } from 'react'

/** Sisa milidetik sampai `until` (0 bila sudah lewat atau tidak ada), diperbarui tiap detik. */
export function useRemainingMs(until: Date | undefined): number {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    if (!until) return
    setNow(Date.now())
    const id = window.setInterval(() => setNow(Date.now()), 1000)
    return () => window.clearInterval(id)
  }, [until])

  return until ? Math.max(0, until.getTime() - now) : 0
}

/** `m:ss`, dibulatkan ke atas agar tidak menampilkan 0:00 selagi masih terkunci. */
export function formatCountdown(ms: number): string {
  const total = Math.ceil(ms / 1000)
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`
}
