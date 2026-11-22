import { fireEvent, screen } from '@testing-library/react'

/**
 * Riwayat membuka bulan berjalan (PRD 6.3), sedangkan data uji bertanggal tetap. Helper ini
 * memilih bulan data uji; tidak berbuat apa-apa jika pemilih periode tidak tampil (belum ada transaksi).
 */
export function showHistoryMonth(month = '2026-01') {
  const input = screen.queryByLabelText('Pilih bulan dan tahun')
  if (input) fireEvent.change(input, { target: { value: month } })
}
