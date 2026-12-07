# Progress NADI

Terakhir diperbarui: 2026-11-23. Branch aktif: `sprint-2-finance-foundation` (belum di-merge ke `main`). Terakhir di-commit: `29605c9`.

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
  - Export CSV/PDF: tombol Ekspor di Riwayat. CSV semua transaksi atau mengikuti periode dan filter (kolom tanggal, nama, jenis, kategori, nominal, catatan, sumber); PDF laporan periode (periode, total pemasukan, total pengeluaran, selisih, saldo, daftar transaksi). `ExportService` di `core/services`, penulis CSV/PDF murni tanpa dependensi, penyimpanan berkas lewat adapter `core/platform/file`. `d358dfc`
  - PIN dan keamanan: PIN 6 digit (aktifkan, ubah, nonaktifkan di Profil > Keamanan), layar kunci, batas percobaan gagal, auto-lock 1 menit di latar belakang. `SecurityService` di `core/services`; kredensial di tabel terpisah `security_credentials` (migrasi v3); PBKDF2 lewat adapter `core/platform/crypto`; Page Visibility lewat adapter `core/platform/lifecycle`. Gerbang kunci (`SecurityGate`) berada di luar `FinanceProvider`: saat terkunci, data keuangan tidak dimuat dan tidak dirender.
  - Desain teknis Backup & Restore final (hanya dokumentasi; belum ada kode, belum ada dependency baru): keputusan Product Owner dicatat di PRD 9.4/9.5, Technical Specification bagian 9, dan Blueprint 9.2/10 (lihat bagian "Backup & Restore" di bawah). Difinalisasi sebelum T1: siklus hidup DEK (extractable hanya untuk `wrapKey`, non-extractable saat restore), rotasi Recovery Key dengan masa transisi dua kunci, dan urutan backup cloud dengan verifikasi sebelum pencatatan metadata.
  - T1 Backup & Restore (inti kripto; disetujui PO): Recovery Key (generator CSPRNG, Crockford base32 56 karakter + checksum, parser dan normalisasi), handle HKDF non-extractable, KEK per backup, DEK per backup (extractable hanya untuk `wrapKey`; hasil `unwrapKey` non-extractable, usage decrypt), envelope AES-256-GCM dengan byte header yang sama sebagai AAD payload dan AAD pembungkus `NADI-wrap-v1|backupId|kid`, serializer `Date` bertanda, validator struktur payload, gzip dengan batas keluaran. Adapter Web Crypto di `core/platform/crypto/backupCrypto.ts`; logika di `core/backup/`. Tidak ada migrasi, penyimpanan, rotasi, restore, Supabase, atau UI (T2 sampai T7 belum dimulai).
  - T1 — pengujian: 131 tes baru (Recovery Key, derivasi, round-trip, kunci salah, manipulasi ciphertext/header/wrappedDek/AAD, file malformed dan terpotong, versi tidak didukung, batas ukuran, IV dan salt unik, aturan statis tanpa `Math.random`/`console`/storage/Node). Kode produksi yang sama juga dijalankan di Chrome 157 desktop (bundel sementara di luar repo): 16 dari 16 pemeriksaan lulus. Safari iOS dan Chrome Android belum diuji (OPEN 5).
  - T1 follow-up review (disetujui PO): versi (`formatVersion`, `encVersion`, versi payload) diperiksa sebelum validasi struktur sehingga versi baru dengan field berbeda menjadi `UnsupportedBackupVersionError`; hanya `OperationError` (kegagalan autentikasi AES-GCM) yang menjadi `BackupDecryptError`, galat lain (`NotSupportedError`, `TypeError`, `WebCryptoUnavailableError`) diteruskan apa adanya; batas berkas 48.000.000 byte dengan pre-check eksak sebelum enkripsi payload; golden vector (`src/test/goldenBackup.ts`, `goldenVector.test.ts`: verifikasi independen dengan literal spesifikasi, fixture dibuka produksi, dan produksi menghasilkan fixture byte demi byte dengan acak/DEK dikunci); tanggal ISO harus kanonik (30 Februari ditolak); `NaN`/`Infinity` ditolak saat serialisasi (`non-finite-number`); spy pada operasi `crypto.subtle` untuk extractability, usages, dan AAD; batas dekompresi 32 MiB; fungsi ber-Promise kini async (galat menjadi rejection); klasifikasi Unicode Recovery Key (huruf besar hanya a-z ASCII, panjang per karakter); `BackupKey`/`createBackupKey` mengikat handle dan `kid` (aditif; `encryptBackup({ ...key, ... })`, `decryptBackup(file, key)` menolak `kid` yang berbeda dari header sebelum kripto).
- Validasi terakhir: 937 tes lulus, lint dan build bersih; PDF hasil nyata dibaca benar oleh poppler `pdftotext`. `format:check` hanya gagal pada `tsconfig.app.json` (lihat utang).

## Belum dikerjakan

- Pemilih ikon kategori (PRD 9.2): belum selesai karena `IconName` hanya berisi ikon navigasi dan diputuskan tidak menambah aset ikon baru. `CategoryService` sudah menerima `icon`; UI menunggu keputusan.
- Scan nota dan OCR.
- Biometrik (PRD 9.4): DITUNDA sampai implementasi native lewat Capacitor (keputusan). Tidak ada kode WebAuthn. PIN dan auto-lock berdiri sendiri; adapter `core/platform/biometric/` masih kosong.
- Backup dan restore: desain final disetujui; implementasi T1 sampai T7 belum dimulai (lihat "Backup & Restore — tahapan"). Menunggu penyelesaian item OPEN T0.
- PWA (vite-plugin-pwa, uji instalasi dan offline).
- Rilis (deploy, uji perangkat nyata).
- Muka 2 (Progress Harian) dan Muka 3 (Project) di luar scope V1.

## Teknologi

- Terpasang: React 19, TypeScript ~5.9, Vite, Tailwind v4, Zustand, Dexie, Vitest + RTL, fake-indexeddb (dev), ESLint, Prettier.
- Belum ada dan jangan diasumsikan ada: Zod, vite-plugin-pwa, Supabase (`@supabase/supabase-js` disetujui tetapi HANYA dipasang pada tahap T4), Capacitor, Playwright, router, `.env.example`.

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
- PIN — batas keamanan (Blueprint 9.3): PIN dan auto-lock hanya melindungi akses lewat antarmuka aplikasi. Data IndexedDB TIDAK dienkripsi; orang yang dapat membuka alat pengembang peramban/berkas profil peramban dapat membaca data dan hash PIN. Jangan mengklaim enkripsi lokal.
- PIN — hash (disetujui): PBKDF2-HMAC-SHA-256 lewat Web Crypto, 600.000 putaran, salt acak 16 byte per PIN, 256 bit keluaran; parameter disimpan bersama hash (siap dinaikkan). Perbandingan hash memakai `bytesEqual` (tanpa percabangan terhadap isi) tetapi JavaScript TIDAK menjamin waktu konstan; risikonya kecil karena yang dibandingkan adalah keluaran PBKDF2 dari tebakan, bukan PIN. Ruang PIN hanya 10^6, jadi hash bukan pertahanan utama terhadap pembaca IndexedDB; batas percobaan hanya menahan penebakan lewat antarmuka.
- PIN — batas percobaan: 5 kegagalan berturut-turut tanpa kunci, lalu kunci 30 dtk, 1, 5, 15 menit, dan 1 jam (tetap 1 jam setelahnya); penghitung dan waktu kunci disimpan, jadi bertahan setelah aplikasi ditutup. Percobaan dicatat SEBELUM hash diperiksa (menutup celah penutupan paksa dan percobaan serentak). Tangga ini disetujui Product Owner. Kunci memakai jam perangkat: mengubah jam, atau menghapus data situs, melewatinya.
- PIN — auto-lock: dihitung dari selisih waktu saat kembali tampil (Page Visibility API), karena timer tab latar belakang ditahan peramban. Jam mundur dianggap utak-atik dan mengunci. Pembukaan aplikasi baru selalu terkunci bila PIN aktif. Aplikasi yang diproses sistem tanpa memicu visibilitychange tidak tercakup.
- PIN — lupa PIN: belum ada pemulihan (OPEN; dirancang bersama sistem backup). Recovery Key melindungi backup, bukan PIN. Saat ini satu-satunya jalan adalah menghapus data situs, yang menghapus seluruh data lokal; jalur "hapus data situs lalu restore dari backup" secara teknis mungkin bila backup ada, tetapi belum ditetapkan sebagai kebijakan. UI menjelaskan hal ini di Profil > Keamanan dan di layar kunci.
- PIN — gagal tertutup: selama status keamanan belum dimuat atau gagal dimuat, konten tidak ditampilkan. Web Crypto membutuhkan HTTPS/localhost; di luar itu PIN tidak dapat diatur.
- PIN — PIN lemah ditolak (keputusan) saat aktivasi dan saat ganti PIN, sebelum PIN lama diperiksa (tidak menghabiskan percobaan): semua digit sama (000000), urutan naik/turun satu angka (123456, 654321, 012345, 987654), dan pola 2 atau 3 digit berulang (121212, 123123). Urutan yang memutar lewat 9→0 (567890) dan pola lain (112233, 123321) masih diterima. Kebijakan ini bukan jaminan PIN kuat.
- PIN — pengujian fungsi hash: dibandingkan dengan vektor uji PBKDF2-HMAC-SHA-256 dari RFC 7914 Bagian 11 (RFC itu mendefinisikan scrypt, tetapi Bagian 11-nya memuat vektor PBKDF2: `passwd`/`salt`/c=1 dan `Password`/`NaCl`/c=80000, dkLen 64). Tes membandingkan 32 byte pertama (hasher menurunkan 256 bit; blok pertama PBKDF2 sama untuk dkLen 32 dan 64). Ditambah tiga vektor `password`/`salt` (c=1, 2, 4096) yang banyak dipublikasikan, BUKAN dari RFC 7914. Isi RFC diperiksa langsung dari rfc-editor.org.
- PIN — backup: `security_credentials` TIDAK ikut payload backup dan TIDAK ditimpa atau dihapus saat restore (diputuskan; Technical Specification 9.4). Restore memakai transaksi Dexie terpisah yang hanya mencakup empat tabel payload; `NadiDatabase.runInTransaction` mencakup `security_credentials` dan tidak boleh dipakai untuk restore. Saat ini hanya `SecurityService`/`SecurityRepository` yang membaca tabel itu. Belum diimplementasikan.
- Versi di Tentang Aplikasi dibaca dari `package.json` lewat impor JSON (tanpa perubahan konfigurasi).
- Pendengar panah kiri/kanan di `MainLayout` tidak memeriksa target, sehingga panah di kolom teks pada sheet transaksi ikut memindahkan wajah. Halaman Profil sudah menahannya; sheet lama belum.
- Duplikasi kecil yang belum dirapikan: logika focus trap di empat tempat (tiga sheet + Profil), filter "bisa dipulihkan" di `HistoryPanel` dan `TrashPanel`.

## Keputusan terbuka

Sudah diputuskan: cloud backup provider (Supabase) dan autentikasi backup (Email OTP). Masih terbuka: OCR provider, enkripsi data lokal (terpisah dari enkripsi backup), dan hosting. Jangan diputuskan sendiri; tanyakan dulu.

Biometrik: ditunda sampai implementasi native lewat Capacitor (keputusan). Tidak ada keputusan terbuka tersisa untuk PIN selain pemulihan PIN dan cakupan backup di bawah.

PIN — keputusan tertunda: pemulihan PIN lupa (dirancang bersama backup; OPEN). Pengecualian `security_credentials` dari backup dan restore sudah diputuskan. Sudah disetujui Product Owner: PBKDF2-HMAC-SHA-256 600.000 putaran, salt acak 16 byte, kebijakan penolakan PIN lemah, tangga lockout 30 dtk / 1 / 5 / 15 menit lalu 1 jam berulang, dan penundaan biometrik sampai implementasi native.

Ikon kategori: PRD 9.2 meminta pengguna dapat mengubah ikon kategori, tetapi set ikon yang ada tidak cocok dan menambah aset ikon belum disetujui. Perlu keputusan sebelum UI pemilih ikon dibuat.

## Backup & Restore — keputusan final Product Owner

Detail teknis: Technical Specification bagian 9. Belum ada kode.

1. Cloud provider: Supabase.
2. Autentikasi: Email OTP.
3. Enkripsi: envelope encryption; Recovery Key 256-bit, HKDF-SHA-256, KEK per backup, DEK per backup, AES-256-GCM, AAD.
4. Recovery Key ditampilkan satu kali saat pembuatan atau rotasi dan harus dikonfirmasi sebelum backup aktif.
5. Cloud mempertahankan 7 backup sukses terbaru.
6. Sampah ikut backup dengan `deletedAt` dipertahankan.
7. Restore: replace-all, validasi penuh, safety snapshot, transaksi atomik, verifikasi.
8. Safety snapshot lokal terenkripsi, retensi 7 hari.
9. Rotasi Recovery Key: backup dengan key baru harus berhasil dan terverifikasi sebelum backup lama dihapus.
10. PIN wajib untuk restore dan rotasi jika PIN aktif.
11. `@supabase/supabase-js` disetujui, hanya dipasang pada tahap T4.
12. Arah custom SMTP disetujui; provider belum dipilih.

### Backup & Restore — OPEN

1. Provider SMTP untuk OTP. Email bawaan Supabase dibatasi 2 email per jam menurut dokumentasi resmi yang dibaca.
2. Izin eksplisit untuk mengubah konfigurasi Supabase (project, bucket, RLS, migrasi SQL, template email berisi `{{ .Token }}`, SMTP). CLAUDE.md melarang perubahan konfigurasi Supabase tanpa izin; belum ada yang dibuat atau diubah.
3. Verifikasi RLS dan Storage SELECT/DELETE berbasis folder. Hanya contoh INSERT yang terdokumentasi di halaman yang dibaca; wajib diuji dengan dua pengguna.
4. Perilaku refresh sesi `supabase-js` saat offline (tidak dinyatakan di dokumentasi yang dibaca).
5. Pengujian nyata Android Chrome dan iOS Safari/PWA. Yang sudah diuji hanya Chrome 157 desktop (Windows, headless): handle HKDF non-extractable bertahan lintas penutupan peramban, AES-GCM wrapKey dengan AAD, AES-KW, gzip, dan Web Locks berfungsi. `persist()` bernilai false di sana.
6. Dampak ukuran bundle `@supabase/supabase-js` (belum diukur; dimuat dinamis).
7. Aturan validasi dan penanganan audit log orphan (tolak atau buang; validasi bentuk audit; Zod atau validator manual).
8. Skema lokal sebelum T2: persetujuan usulan `backup_keys` multi-baris per `kid` dengan `status` (pending, active, retiring) untuk rotasi dengan masa transisi (Technical Specification 9.3), dan konflik `app_settings` (Blueprint 4.4, Tech Spec bagian 6) dengan `backup_metadata`/`backup_keys`. Belum diputuskan; tidak ada perubahan skema.
9. Parameter T1 yang tidak ditetapkan spesifikasi dan dipilih saat implementasi (dikonfirmasi PO; tidak mengubah algoritma, AAD, atau format yang sudah dikunci): isi `magic` = ASCII `NADIBKUP`; panjang header u32 big-endian; header maksimal 8 KiB; berkas maksimal 48.000.000 byte untuk SELURUH berkas (magic + panjang header + header + ciphertext; di bawah batas 50 MB Supabase Free, ditegakkan juga di pre-check enkripsi dengan rumus yang sama dengan `encodeEnvelope`); keluaran dekompresi maksimal 32 MiB (ditegakkan saat aliran dekompresi berjalan, aliran dibatalkan begitu melewati batas); `kid` = 8 byte acak dalam 16 karakter heksa kecil; `backupId` = UUID; `appVersion` = `[0-9A-Za-z.+-]{1,32}`; gzip dipakai otomatis bila `CompressionStream` tersedia; parser menolak kunci header tambahan dan memaksa `kdf.info` = `nadi-backup-kek-v1|kid`. `magic` dan panjang header tidak ikut AAD (spesifikasi menetapkan AAD = byte header); perubahan padanya menyebabkan penolakan format atau kegagalan dekripsi.
10. Validasi isi baris payload (tipe field, nominal, relasi kategori, profil tunggal, audit orphan) sengaja TIDAK dikerjakan di T1; menunggu OPEN 7 dan validasi restore (T3).

### Backup & Restore — tahapan

| Tahap | Isi | Bergantung pada |
| --- | --- | --- |
| T0 | Persetujuan dan konfigurasi (item OPEN). Tanpa kode. | PO |
| T1 | Inti murni: serializer Date bertanda, validator struktur, envelope kripto, parser Recovery Key, tes. SELESAI, disetujui PO (OPEN 9 dikonfirmasi) | Persetujuan memulai |
| T2 | Migrasi v4 (`backup_metadata`, `backup_keys`, `restore_snapshots`), repository, key store | T1 dan OPEN 8 |
| T3 | Restore lokal: transaksi terpisah, safety snapshot, rollback, verifikasi, tes atomik | T1, T2 |
| T4 | Gateway Supabase (OTP, unggah, daftar, unduh, pangkas, yatim), tes RLS; pasang `supabase-js` | T0 |
| T5 | `BackupService` (manual, otomatis, retry, Web Locks) | T2, T3, T4 |
| T6 | UI: wizard setup dan restore, Profil > Data & Backup, Informasi Penyimpanan | T5 |
| T7 | Uji perangkat nyata, tinjauan keamanan, uji PWA | T6 |

### Konflik atau ketidakselarasan antar-dokumen (belum diputuskan)

- Blueprint 4.4 (`AppSettings.backupEnabled`) dan Technical Specification bagian 6 (`app_settings`: "Backup preferences") berbeda dari desain yang memakai tabel `backup_metadata` dan `backup_keys`. Di kode tidak ada tabel `app_settings`; pengaturan saat ini ada di `financial_profile`. Dicatat sebagai OPEN 8 untuk diselesaikan sebelum T2; belum ada yang diubah.
- Definisi `backup_metadata` berbeda di PRD 12.5 (backup_date, backup_type, backup_status, backup_size, cloud_reference), Technical Specification bagian 6 (timestamp, status, version, identifier), dan bagian 9.5 (field desain final). PRD 12.5 bersifat konseptual dan kini merujuk ke 9.5; harmonisasi final ditentukan saat T2.
- Technical Specification bagian 2 menyebut Zod untuk validasi, sedangkan Zod belum terpasang dan keputusan dependency baru memerlukan persetujuan (terkait OPEN 7).
- Technical Specification bagian 15 memiliki butir duplikat (1/2, 3/4, 5/6, 7/8, 9/10) dan bagian 14 memiliki judul "Phase 1" ganda; PRD bagian 17 masih memuat keputusan lama yang sudah ditetapkan (framework, database lokal, dst.). Tidak diubah selain butir backup.
- Blueprint 8.6 sebelumnya ambigu tentang Sampah dalam backup; sudah diselaraskan dengan keputusan PO (Sampah ikut backup dengan `deletedAt`).

## Langkah berikutnya

1. SELESAI (2026-12-07): `baseUrl` dihapus dari `tsconfig.app.json` (tidak diperlukan oleh `paths` sejak TS 4.1), `sample.txt` dihapus. Test 937/937, lint, format, build lulus. Catatan: satu tes gagal sekali lalu lulus di dua run berikutnya (flaky, nama tes belum tercatat; dugaan: tes berbasis waktu/PBKDF2 di bawah beban).
2. Merge `sprint-2-finance-foundation` ke `main` bila disetujui.
3. Selesaikan item OPEN: T0 (provider SMTP, izin konfigurasi Supabase) dan OPEN 8 (skema lokal) sebelum T2; putuskan ikon kategori. T2 baru dimulai atas perintah.
4. Lanjut sesuai Blueprint (Sprint 5: scan nota/OCR).
