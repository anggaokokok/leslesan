# Design: Platform SaaS Kursus Olahraga & Musik — Penilaian dan Kenaikan Level

Tanggal: 2026-11-27
Status: Disetujui untuk implementasi (2026-11-27)

## Intent & Why

Tempat les/kursus olahraga dan musik kesulitan mencatat perkembangan siswa karena jumlah siswa dan pelatih banyak. Pelatih — banyak di antaranya bekerja sampingan — tidak sempat mencatat. Ketika wali murid bertanya, tidak ada jawaban yang cepat dan konsisten. Aplikasi ini dibangun sebagai SaaS multi-tenant agar banyak tempat les bisa memakainya dengan sistem jenjang mereka masing-masing.

Akar masalah yang memotivasi proyek ini bukan "aturan kenaikan level yang belum bagus", melainkan **data perkembangan yang tidak pernah masuk**. Karena itu jalur pencatatan pelatih diprioritaskan di atas engine aturan.

## Goals

- Pelatih bisa mencatat penilaian per sesi dalam hitungan detik dari telepon.
- Wali murid bisa memantau perkembangan anak tanpa harus bertanya ke pelatih.
- Admin bisa mengelola murid, kelas, pelatih, dan mengonfigurasi sistem jenjang tenant-nya.
- Satu platform bisa dipakai banyak tenant dengan mekanisme kenaikan level yang berbeda.
- Owner platform bisa mengelola akun tenant dan status langganannya dari satu konsol.

## Non-goals

- Integrasi payment gateway dan penagihan otomatis (belum masuk scope; v1 hanya mengelola status langganan).
- Penjadwalan kelas yang kompleks (bisa menyusul).
- Rule-builder bebas yang memungkinkan tenant menulis logika arbitrer atau upload script.
- Aplikasi native yang wajib di-install (v1 memakai PWA).

## Anti-goals (hal yang membuat aplikasi gagal meski teknisnya jalan)

- Pelatih tidak jadi mencatat karena form terlalu ribet — kembali ke masalah awal.
- Data historis tidak bisa direproduksi karena aturan berubah tanpa versi.
- Laporan lambat atau tidak deterministik karena query langsung ke JSON config.
- Wali murid melihat angka mentah yang tidak punya arti bagi mereka.

## Constraints

- Pelatih sebagian besar pekerjaan sampingan → input harus ≤ ~10 detik per murid.
- Satu tenant = satu mekanisme kenaikan level dan satu aturan approver, berlaku untuk semua program (olahraga dan musik). Tangga level dan checklist bersifat per program.
- Keputusan akhir kenaikan level selalu di tangan pelatih.
- Nilai disimpan sebagai angka; predikat adalah turunan yang bisa diubah lewat config tanpa mengubah riwayat.

## Approaches

### A. Config engine dengan skema tertutup (DIPILIH)

Core event ditetapkan (fixed). Tiap tenant memiliki satu policy JSON dengan node-type tertutup: `threshold`, `sum/count`, `approver`, `AND/OR`. Tiga template mekanisme tersedia: Ujian, Poin, Manual. Ada dry-run pada data historis sebelum publish, dan proyeksi ter-index untuk laporan.

- Plus: fleksibel tapi tetap bisa diuji, di-query, dan didukung; cocok untuk SaaS multi-tenant.
- Minus: butuh disiplin desain skema di awal; tenant tidak bisa mengarang aturan bebas.

### B. Preset kaku tanpa engine

Tiga mekanisme di-hardcode; tenant hanya memilih dan mengubah angka/nama.

- Plus: paling cepat jadi.
- Minus: tidak memenuhi keinginan "sangat custom"; tenant dengan aturan unik harus ditolak atau aplikasi dibangun ulang.

### C. Rule-builder bebas / custom field

Tenant bisa membuat field dan aturan apa saja lewat UI.

- Plus: fleksibilitas maksimal di atas kertas.
- Minus: laporan lambat dan tidak deterministik, support mustahil, permukaan serangan besar.

**Keputusan:** A dipilih. B terlalu kaku untuk janji SaaS; C mengorbankan prediktabilitas dan kemampuan support yang justru dibutuhkan tenant. A memberi fleksibilitas yang cukup dengan batas yang bisa diuji.

## Keputusan Desain yang Sudah Disepakati

### Peran

- **Admin:** mengelola murid, kelas, pelatih, dan konfigurasi jenjang tenant.
- **Pelatih:** mencatat penilaian per sesi dan memberikan keputusan akhir kenaikan level.
- **Wali murid:** memantau perkembangan anak melalui tampilan yang mudah dipahami.
- **Owner platform (super-admin):** mengelola akun tenant, paket, dan status langganan; tidak mengakses data internal tenant (murid, penilaian).

### Model data inti (fixed)

- `Tenant`
- `User` + role (admin / pelatih / wali)
- `Student`
- `Program` (olahraga / musik)
- `ClassSession`
- `AssessmentEvent { actor, time, context, result, policy_version }`
- `PromotionDecision { from_level, to_level, basis, approver, policy_version }`
- Riwayat penilaian dan keputusan bersifat immutable (append-only).

### Config per tenant (policy)

- Satu policy aktif per tenant, berlaku untuk semua program di tenant itu.
- Tangga level dan checklist didefinisikan per program di dalam tenant. Mekanisme dan aturan approver tetap satu untuk seluruh tenant.
- Tiga template mekanisme: **Ujian** (skor + penguji), **Poin** (akumulasi poin), **Manual** (keputusan pelatih).
- Node-type tertutup: `threshold`, `sum/count`, `approver`, `AND/OR`.
- `approver(pelatih)` wajib sebagai node terakhir di semua policy — kenaikan level tidak pernah otomatis.
- Sinyal (rata-rata checklist, akumulasi poin, hasil ujian) adalah bukti, bukan pemicu otomatis; boleh dikombinasikan dengan `AND/OR`.
- Poin diakumulasikan per jenjang dan di-reset setelah kenaikan level; ambang berlaku untuk setiap jenjang. Event lama tetap tersimpan, hanya proyeksi yang dibatasi ke jenjang berjalan.
- Untuk tenant ujian dengan beberapa percobaan, yang dihitung adalah skor terbaik.
- Policy memiliki `version` dan `effective_from`; setiap assessment menyimpan `policy_version` agar nilai historis reproducible.
- Wajib ada simulasi dry-run pada data historis sebelum config dipublish.
- JSON bukan sumber query. Evaluator menulis proyeksi bertipe `student_level_progress` dan `promotion_eligibility` yang di-index; proyeksi inilah sumber untuk laporan dan tampilan.

### Input pelatih

- Mobile-web (PWA), dibuka langsung setelah sesi.
- Pelatih melihat daftar murid yang baru saja dilatih.
- Checklist 3–5 komponen yang diambil dari config tenant (misal gaya bebas, gaya dada, gaya punggung, kickboard untuk renang) — bukan daftar panjang.
- Nilai angka per komponen; nilai sebelumnya jadi default, pelatih hanya mengubah yang berubah.
- Catatan singkat opsional, boleh kosong.
- Tombol "Simpan & lanjut" membawa murid berikutnya dengan checklist yang sama.

### Tampilan wali murid

- Sadar mekanisme: tenant poin menampilkan persentase progres; tenant ujian menampilkan status ujian; tenant manual menampilkan "menunggu keputusan pelatih".
- Predikat (Belum / Cukup / Baik / Sangat baik) dihitung dari angka memakai config tenant, bukan disimpan sebagai data.

### Konsol owner platform

- Halaman terpisah hanya untuk peran owner platform.
- Daftar tenant/member SaaS dengan status: trial, aktif, expired, suspended.
- Kelola paket langganan: nama paket, kuota murid dan pelatih, tanggal berakhir.
- Buat tenant baru, ubah paket, aktifkan/nonaktifkan tenant.
- Batas akses: owner tidak melihat atau mengubah data murid dan penilaian di dalam tenant.
- Saat langganan expired, tenant masuk mode read-only: data tetap bisa dilihat, input penilaian baru dihentikan sampai diperpanjang.
- Kuota pada paket v1 hanya dicatat dan ditampilkan, belum memblokir input.

### Medium / teknologi

- PWA untuk pelatih dan wali murid (tanpa install, satu codebase), web admin untuk admin.
- Ini adalah keputusan yang dibuat atas nama user karena user berbicara soal hasil, bukan teknologi; bukan sesuatu yang disetujui user secara eksplisit.

## Keputusan yang Dibuat Atas Nama User

Berikut keputusan yang dibuat karena user meminta saya memilih, bukan karena user menyetujuinya secara eksplisit. Silakan koreksi saat membaca dokumen ini.

- Daftar murid pada sesi berasal dari pendaftaran `Kelas`; `ClassSession` merujuk ke `Kelas`. Tidak ada check-in terpisah di v1.
- Koreksi nilai dicatat sebagai event pembetulan baru yang merujuk ke event asli; tidak ada edit di tempat (append-only).
- Saat policy versi baru dipublish, event lama tetap dievaluasi dengan `policy_version` saat kejadian, sehingga predikat historis tidak bergeser. `effective_from` boleh dijadwalkan ke depan.
- Tangga level dan checklist per program; mekanisme dan approver per tenant.
- Poin dihitung per jenjang dan di-reset setelah naik level; ujian memakai skor terbaik.
- Medium: PWA untuk pelatih dan wali murid, web admin untuk admin.
- Saat langganan expired, tenant menjadi read-only; kuota paket belum memblokir input di v1.

## Yang Diserahkan ke Builder

- Pilihan framework/stack spesifik dan struktur proyek.
- Detail JSON Schema untuk policy tenant dan validatornya.
- Detail UI/UX visual (layout, warna, komponen) — prinsipnya sudah di atas, tampilannya belum.
- Strategi seeding tenant pertama dan migrasi data lama jika ada.
- Strategi testing, termasuk pengujian evaluator policy terhadap data historis.
- Detail autentikasi dan pembatasan akses per peran.
