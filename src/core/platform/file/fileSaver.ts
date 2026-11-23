/** Berkas hasil ekspor yang siap disimpan ke perangkat. */
export type SavableFile = {
  filename: string
  mimeType: string
  data: Uint8Array<ArrayBuffer>
}

/** Adapter penyimpanan berkas (Tech Spec 12): implementasi web dapat diganti saat Capacitor. */
export type FileSaver = (file: SavableFile) => Promise<void>

/** Implementasi web: memicu unduhan peramban lewat Blob dan tautan sementara. */
export const saveFileInBrowser: FileSaver = async (file) => {
  const url = URL.createObjectURL(new Blob([file.data], { type: file.mimeType }))
  try {
    const link = document.createElement('a')
    link.href = url
    link.download = file.filename
    link.rel = 'noopener'
    document.body.append(link)
    link.click()
    link.remove()
  } finally {
    // Ditunda agar peramban sempat memulai unduhan sebelum URL dicabut.
    window.setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
}
