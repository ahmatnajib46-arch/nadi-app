# Progress NADI

Terakhir diperbarui: 2026-11-23. Branch aktif: `sprint-2-finance-foundation` (belum di-merge ke `main`). Terakhir di-commit: `d061c5e`.

## Selesai

- **Sprint 0** — scaffold proyek.
- **Sprint 1** — shell: navigasi global, swipe antar-muka, header adaptif, placeholder Muka 2/3.
- **Sprint 2 — Finance** (Muka 1):
  - Fondasi: Dexie + migrasi berversi, repository, service (saldo, transaksi, kategori, profil), audit log. `7af53c1`
  - UI: setup saldo awal, Beranda (saldo, ringkasan bulan ini, transaksi terbaru), pencatatan manual, riwayat.
  - Input bahasa alami untuk transaksi. `47e987f`
  - Edit, hapus (soft delete), Sampah + pulihkan (30 hari), hapus permanen otomatis setelah 30 hari, Detail dan Detail Lengkap dengan riwayat perubahan. `db813ed`
  - Riwayat: pencarian (nama, kategori, nominal, catatan), filter jenis dan kategori, pemilih periode (bulan, rentang khusus), ringkasan pemasukan/pengeluaran/selisih periode. `4ac1c2d`
  - Profil & Pengaturan (dibuka dari ikon profil di header): ubah Saldo Awal dengan konfirmasi dan audit, pengelolaan kategori (tambah, ubah nama, nonaktifkan/aktifkan; aturan di `CategoryService`), Preferensi (hanya baca), Tentang Aplikasi (dengan versi). Kategori cadangan parser dikenali lewat ID. `d061c5e`
  - Export CSV/PDF: tombol Ekspor di Riwayat. CSV semua transaksi atau mengikuti periode dan filter (kolom tanggal, nama, jenis, kategori, nominal, catatan, sumber); PDF laporan periode (periode, total pemasukan, total pengeluaran, selisih, saldo, daftar transaksi). `ExportService` di `core/services`, penulis CSV/PDF murni tanpa dependensi, penyimpanan berkas lewat adapter `core/platform/file`.
- Validasi terakhir: 659 tes lulus, lint dan build bersih; PDF hasil nyata dibaca benar oleh poppler `pdftotext`. `format:check` hanya gagal pada `tsconfig.app.json` (lihat utang).

## Belum dikerjakan

- Pemilih ikon kategori (PRD 9.2): belum selesai karena `IconName` hanya berisi ikon navigasi dan diputuskan tidak menambah aset ikon baru. `CategoryService` sudah menerima `icon`; UI menunggu keputusan.
- Scan nota dan OCR.
- PIN.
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
- Export — keputusan yang sudah disetujui dan diterapkan: (1) PDF menampilkan "Saldo saat ini (per tanggal dibuat)", bukan saldo akhir periode; (2) transaksi sebelum tanggal mulai tetap diekspor tetapi tidak masuk total dan saldo; Saldo Awal tidak ada di CSV dan tampil sebagai entri khusus di PDF (di bawah transaksi yang dihitung, seperti Riwayat); (3) urutan terbaru ke terlama di CSV dan PDF; (4) nominal CSV bilangan bulat polos, tanggal `DD/MM/YYYY HH:mm` pada zona waktu profil; (5) cakupan tanpa transaksi ditolak dengan pesan, tidak ada berkas kosong.
- Export — penanda transaksi sebelum tanggal mulai: PDF memberi `*` pada nominal dengan catatan kaki dan baris redup; CSV memberi awalan `[Sebelum tanggal mulai pencatatan, tidak dihitung ke saldo dan total]` di kolom Catatan (7 kolom PRD tidak berubah). Konsekuensi: kolom Catatan CSV bukan lagi catatan murni pengguna untuk baris tersebut.
- Export — CSV memakai pemisah titik koma (format id-ID memakai desimal koma, dan di wilayah itu Excel memakai titik koma sebagai pemisah daftar), UTF-8 dengan BOM, CRLF. Diuji dengan pembaca CSV RFC 4180 (7 kolom per baris, termasuk sel berisi `;`, `,`, `"`, baris baru). EXCEL NYATA TIDAK DIUJI. Keterbatasan: Excel berlokal Inggris (pemisah daftar koma) bisa menampilkan satu kolom saat dibuka dengan klik ganda; solusinya Data > From Text/CSV. Baris `sep=;` sengaja tidak dipakai karena tampil sebagai data di Google Sheets/LibreOffice. Excel berlokal AS juga dapat menafsirkan `DD/MM/YYYY` terbalik (bulan/hari); format ini ditetapkan PRD 9.3.
- Export — PDF memakai font bawaan (Helvetica/WinAnsi): huruf berdiakritik yang dapat diuraikan (ā, Č, Ż) disederhanakan ke huruf dasar; karakter lain (CJK, emoji, Ł/ł/Đ) menjadi satu `?` per rangkaian. Penggantian tidak diam-diam: PDF memuat catatan kaki dan UI menampilkan catatan setelah ekspor berhasil. Teks lengkap tersedia lewat CSV. Upgrade bila perlu: menanam font TrueType.
- Export — belum diuji di perangkat nyata: unduhan pada PWA iOS; belum ada tombol bagikan (Web Share), hanya unduh.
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
