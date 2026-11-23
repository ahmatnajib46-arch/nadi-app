/**
 * Adapter siklus hidup aplikasi: memberi tahu saat aplikasi pindah ke latar belakang atau
 * kembali tampil (Page Visibility API). Mengembalikan fungsi untuk berhenti berlangganan.
 */
export function onVisibilityChange(listener: (visible: boolean) => void): () => void {
  const handle = () => listener(document.visibilityState === 'visible')
  document.addEventListener('visibilitychange', handle)
  return () => document.removeEventListener('visibilitychange', handle)
}
