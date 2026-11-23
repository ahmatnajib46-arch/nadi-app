# Progress NADI

Terakhir diperbarui: 2026-11-23. Branch aktif: `sprint-2-finance-foundation` (belum di-merge ke `main`). Terakhir: `4ac1c2d`.

## Selesai

- **Sprint 0** — scaffold proyek.
- **Sprint 1** — shell: navigasi global, swipe antar-muka, header adaptif, placeholder Muka 2/3.
- **Sprint 2 — Finance** (Muka 1):
  - Fondasi: Dexie + migrasi berversi, repository, service (saldo, transaksi, kategori, profil), audit log. `7af53c1`
  - UI: setup saldo awal, Beranda (saldo, ringkasan bulan ini, transaksi terbaru), pencatatan manual, riwayat.
  - Input bahasa alami untuk transaksi. `47e987f`
  - Edit, hapus (soft delete), Sampah + pulihkan (30 hari), hapus permanen otomatis setelah 30 hari, Detail dan Detail Lengkap dengan riwayat perubahan. `db813ed`
  - Riwayat: pencarian (nama, kategori, nominal, catatan), filter jenis dan kategori, pemilih periode (bulan, rentang khusus), ringkasan pemasukan/pengeluaran/selisih periode. `4ac1c2d`
- Validasi terakhir: 577 tes lulus, lint dan build bersih.

## Belum dikerjakan

- Scan nota dan OCR.
- Profil dan pengaturan.
- PIN.
- Export CSV/PDF.
- Backup dan restore (Supabase, enkripsi).
- PWA (vite-plugin-pwa, uji instalasi dan offline).
- Rilis (deploy, uji perangkat nyata).
- Muka 2 (Progress Harian) dan Muka 3 (Project) di luar scope V1.

## Teknologi

- Terpasang: React 19, TypeScript ~5.9, Vite, Tailwind v4, Zustand, Dexie, Vitest + RTL, fake-indexeddb (dev), ESLint, Prettier.
- Belum ada dan jangan diasumsikan ada: Zod, vite-plugin-pwa, Supabase, Capacitor, Playwright, router, `.env.example`.

## Catatan teknis dan utang

- `tsconfig.app.json` punya perubahan lokal yang belum di-commit (`baseUrl` dihapus, indentasi `paths` salah) sehingga `npm run format:check` gagal. Perlu dikembalikan atau dirapikan.
- `sample.txt` di root adalah file sementara; hapus.
- Ringkasan periode ada di bawah blok kontrol Riwayat, bukan di antara pemilih periode dan filter seperti urutan PRD 6.2. Menyesuaikan butuh memecah `HistoryFilterBar`.
- Pencarian nominal dicocokkan persis; Saldo Awal disembunyikan saat ada pencarian atau filter.
- Duplikasi kecil yang belum dirapikan: logika focus trap di tiga sheet, filter "bisa dipulihkan" di `HistoryPanel` dan `TrashPanel`.

## Keputusan terbuka

Cloud backup provider, OCR provider, enkripsi data lokal, hosting, autentikasi backup. Jangan diputuskan sendiri; tanyakan dulu.

## Langkah berikutnya

1. Rapikan `tsconfig.app.json`, hapus `sample.txt`.
2. Merge `sprint-2-finance-foundation` ke `main` bila disetujui.
3. Lanjut sesuai Blueprint (Sprint 5: scan nota/OCR, profil dan pengaturan, PIN, export).
