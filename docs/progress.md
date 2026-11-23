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
  - Profil & Pengaturan (dibuka dari ikon profil di header): ubah Saldo Awal dengan konfirmasi dan audit, pengelolaan kategori (tambah, ubah nama, nonaktifkan/aktifkan; aturan di `CategoryService`), Preferensi (hanya baca), Tentang Aplikasi. Belum di-commit.
- Validasi terakhir: 604 tes lulus, lint dan build bersih. `format:check` hanya gagal pada `tsconfig.app.json` (lihat utang).

## Belum dikerjakan

- Pemilih ikon kategori (PRD 9.2): belum selesai karena `IconName` hanya berisi ikon navigasi dan diputuskan tidak menambah aset ikon baru. `CategoryService` sudah menerima `icon`; UI menunggu keputusan.
- Scan nota dan OCR.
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
- Ikon kategori belum bisa diubah dari UI: `IconName` hanya berisi ikon navigasi dan kunci ikon kategori bawaan (`banknote`, `utensils`, dst.) tidak ada di sana. Service sudah menerima `icon`; UI-nya menunggu keputusan (lihat Keputusan terbuka).
- Kategori cadangan parser ("Lainnya") dikenali lewat ID tetap (`FALLBACK_CATEGORY_IDS` di `types/finance.ts`), bukan nama, sehingga tetap berlaku walau diganti nama. Jika dinonaktifkan atau tidak ada, kategori dikosongkan dan pengguna diminta memilih.
- Kamus kata kunci parser (mis. "kopi" → Makanan) masih mencocokkan NAMA kategori bawaan. Jika "Makanan" dll. diganti nama, kata kunci itu tidak lagi menunjuk ke kategori tersebut (jatuh ke cadangan).
- Versi di Tentang Aplikasi dibaca dari `package.json` lewat impor JSON (tanpa perubahan konfigurasi).
- Pendengar panah kiri/kanan di `MainLayout` tidak memeriksa target, sehingga panah di kolom teks pada sheet transaksi ikut memindahkan wajah. Halaman Profil sudah menahannya; sheet lama belum.
- Duplikasi kecil yang belum dirapikan: logika focus trap di empat tempat (tiga sheet + Profil), filter "bisa dipulihkan" di `HistoryPanel` dan `TrashPanel`.

## Keputusan terbuka

Cloud backup provider, OCR provider, enkripsi data lokal, hosting, autentikasi backup. Jangan diputuskan sendiri; tanyakan dulu.

Ikon kategori: PRD 9.2 meminta pengguna dapat mengubah ikon kategori, tetapi set ikon yang ada tidak cocok dan menambah aset ikon belum disetujui. Perlu keputusan sebelum UI pemilih ikon dibuat.

## Langkah berikutnya

1. Rapikan `tsconfig.app.json`, hapus `sample.txt`.
2. Merge `sprint-2-finance-foundation` ke `main` bila disetujui.
3. Review lalu commit Profil & Pengaturan; putuskan ikon kategori.
4. Lanjut sesuai Blueprint (Sprint 5: scan nota/OCR, PIN, export).
