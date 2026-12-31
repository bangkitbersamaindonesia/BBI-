# BBI server: pemasangan, testing, dan Cloudflare

## Dua aplikasi yang berbeda

- `npm run dev` / port 5173: demo lama. Data di memori browser. **Jangan arahkan Tunnel production ke sini.**
- `npm start` / port 5181: portal server baru. Login pribadi, database SQLite permanen, validasi izin server, transaksi bersama, jurnal terposting, foto privat, dan audit.

Portal server baru mempunyai antarmuka operasional sendiri. Tata letak dan kelengkapan tampilan belum identik dengan dashboard demo lama. Tidak ada migrasi otomatis data dari tab browser demo. Jangan beranggapan `vite build` mengubah demo menjadi portal server.

## Teknologi dan batas penggunaan

Gunakan Node.js 24.x. Portal server hanya memakai modul bawaan Node; tidak memerlukan `npm install` atau build Vite untuk berjalan. Vite tetap dipakai untuk demo lama.

Database SQLite dengan WAL, `synchronous=FULL`, `BEGIN IMMEDIATE`, revisi global, dan nomor permintaan unik cocok untuk satu perusahaan BBI pada satu server lokal dengan jumlah user kecil. State bisnis tersimpan sebagai dokumen JSON dalam SQLite, bukan skema transaksi PostgreSQL terpisah. Data autentikasi, sesi, audit, foto, dan jurnal memiliki tabel tersendiri. Foto menjadi bagian backup database.

Jalankan satu instance server. Simpan database pada disk lokal, bukan folder jaringan/NAS/cloud-sync. Jangan memakai beberapa replika penulis. Pertumbuhan transaksi besar memerlukan migrasi ke database relasional dengan tabel per entitas, pagination dan pengujian beban. UI saat ini mengambil seluruh data operasional yang diizinkan pada satu snapshot; belum dioptimalkan untuk histori bertahun-tahun.

## Testing lokal

Dari folder proyek:

```sh
node server/manage.mjs seed-test
node server/manage.mjs user
node server/start.mjs
```

`seed-test` hanya untuk database baru kosong dan dilarang pada `NODE_ENV=production`. Tersedia 5 SKU, 3 customer dan 2 vendor; tidak ada password default. Buat user lewat terminal. Untuk Sales gunakan nama persis `Doni`, `Lutfi`, atau `Dipa`. Peran yang diterima: `sales`, `admin1`, `admin2`, `admin3`, `superadmin`.

Buka http://127.0.0.1:5181. Password wajib diisi (1–256 karakter); tidak ditampilkan saat diketik. Admin Super dapat membuat akun lain di menu Users. Username, nama dan role akun tersimpan tidak dapat diganti agar pemilik histori tidak berubah; akun dapat dinonaktifkan, password direset. Reset dan penonaktifan mencabut sesi lama. Sesi berakhir setelah 8 jam.

Jika memakai database testing khusus yang dibuat Codex:

```sh
BBI_DATABASE=data/testing.sqlite node server/start.mjs
```

Akun lokalnya ada dalam `data/testing-credentials.txt`. File ini privat, diabaikan Git, dan tidak disertakan dalam paket distribusi. Jangan memakai password testing untuk produksi.

Windows PowerShell untuk database khusus:

```powershell
$env:BBI_DATABASE = 'data/testing.sqlite'
node server/start.mjs
```

## Alur yang sudah memakai server

1. Sales memilih customer miliknya, membuat SO. Pemeriksaan dan reservasi stok mencakup tiga gudang. Draft PO hanya memuat kekurangan.
2. Admin 1 membuka Sales Order untuk melihat SO terbaru serta stok bebas/alokasi Gudang Lebak, Kediri dan Besar ketika SO disimpan. Saat berpindah menu, data dimuat ulang dari server. Draft PO hanya memuat selisih kekurangan seluruh gudang. Admin 1 membuka Purchase Order, mengoreksi SKU/qty, memilih vendor/gudang/diskon/term of payment, lalu **Simpan**. Otorisasi terkunci sebelum draft disimpan atau ketika form edit terbuka. Setelah Save, buka kembali PO dan otorisasi. **Print / PDF PO** mengambil versi tersimpan dan terotorisasi dari server, lalu pilih Save as PDF dalam dialog cetak. PO stok langsung juga tersedia.
3. PO terotorisasi otomatis menjadi draft bills untuk Admin 2. Draft belum menambah hutang atau stok. Admin 2 dapat menambah/menghapus/mengganti SKU, mengubah qty dan harga, mengisi nomor bills/PPN/tanggal, lalu mengonfirmasi barang diterima serta mengotorisasi sebelum **Otorisasi & Simpan Bills**. Simpan mencatat Accounts Payable dan stok Gudang Lebak secara atomik, termasuk bila gudang tujuan pada PO berbeda. Tujuan PO asli tetap dipertahankan. Kekurangan PO terhadap bills dicatat sebagai loss sales. Tidak ada endpoint edit/hapus bills yang sudah terposting.
4. Draft invoice tetap mengikuti SKU dan qty SO. Harga beli acuan memakai bills tersimpan untuk SO itu; untuk SKU lain memakai bills SKU terakhir sampai tanggal invoice, lalu harga beli master jika tidak ada bills. Harga jual awal mengikuti R = 130% harga beli acuan, P = 105% R, HK = 115% R, pembulatan ribuan. Admin 2 boleh mengoreksi harga per pcs dan qty (termasuk menaikkan qty), serta menambah/menghapus SKU. Harga manual yang valid dihormati pada saat simpan; perubahan tanggal, SKU atau level memperbarui harga awal yang ditampilkan. Snapshot menyimpan acuan dan penanda koreksi harga. Form menampilkan sumber bills serta harga beli acuan; pergantian tanggal, SKU dan level memperbarui harga. Server menghitung ulang ketika diterbitkan serta menyimpan snapshot sumber harga pada invoice. Master harga beli dan HPP rata-rata tertimbang tidak ditimpa. Admin 2 memilih diskon; opsi A/B tetap mengikuti SO. Admin 2 wajib mengonfirmasi barang siap kirim serta mengotorisasi sebelum **Otorisasi & Simpan Invoice**. Sebelum itu, draft tidak mencatat piutang maupun pengeluaran stok. Posting mencatat Accounts Receivable dan pengiriman secara atomik, hanya mengurangi stok bebas Gudang Lebak tanpa mengambil reservasi SO lain. Jika Lebak tidak cukup, seluruh penyimpanan ditolak meskipun gudang lain memiliki stok. Qty invoice perlu dikurangi atau stok dipindahkan ke Lebak terlebih dahulu. Draft tersedia langsung dari SO dan dapat dikoreksi lebih dahulu. Jika SO memiliki PO karena kekurangan stok, selesaikan respons supplier/bills serta penerimaannya sebelum posting invoice, sesuai alur yang sudah ada.
5. Retur diajukan melalui menu tersendiri **Retur**, bukan form Sales Order. **Admin 3 hanya Retur Toko; Admin 1 hanya pengajuan Retur Supplier**. Admin Super mempunyai akses pengawasan keduanya. Pilihan jenis retur disaring sesuai role dan server menolak akses supplier dari Admin 3, termasuk endpoint daftar supplier/dokumen dan pengajuan langsung. Ketik/pilih nama toko/supplier, pilih invoice/bills yang otomatis disaring untuk nama tersebut, lalu semua SKU dokumen muncul. Qty retur terkunci sampai SKU dicentang. Hanya baris tercentang dikirim; qty maksimal sisa dokumen setelah memperhitungkan retur disetujui dan yang masih menunggu. Harga retur berasal dari harga dokumen asli setelah diskon dan tidak dapat diedit. Pengajuan retur toko belum mengubah stok atau tagihan; Admin 1 memeriksa fisik dan menyetujui/menolak, lalu stok di gudang pilihan bertambah dan credit mengurangi invoice. Untuk retur supplier, Admin 1 mengonfirmasi barang telah dikembalikan dan pengurangan bills disepakati supplier, lalu **Simpan & Setujui Retur Supplier**. Server menyimpan pengajuan dan persetujuan, mengurangi stok bebas gudang terpilih serta hutang supplier secara atomik, tanpa tahap persetujuan kedua. Jika gagal validasi, tidak ada pengajuan/credit/stok parsial yang tersimpan. Invoice customer menampilkan **Barang retur**, jumlah setelah retur dan sisa piutang. Bills supplier juga menampilkan **Barang retur**, jumlah setelah retur dan sisa hutang, termasuk pada cetak/PDF bills. Dokumen asli dan jurnal awal tidak ditimpa.
6. Admin 2 mencatat pembayaran/write-off dengan referensi unik. Admin 3 mencatat Write Checks.
7. Server menolak angka tidak valid, stok negatif, pemakaian reservasi berlebih dan jurnal tidak seimbang. Bills, invoice, pembayaran dan jurnal terposting tidak memiliki endpoint edit/hapus.
8. Server menolak penyimpanan dengan revisi lama (HTTP 409); user harus memuat ulang dan meninjau ulang form. Permintaan yang dikirim ulang dengan request ID dan isi sama tidak diproses dua kali.

Status dokumen dan ID pada model lama masih dapat memuat kata `DEMO`; status otoritatifnya adalah transaksi dan jurnal yang tersimpan di server. Penomoran selain SO belum dimigrasi ke format final BBI.

## Hak akses

Izin diperiksa ulang di setiap endpoint; browser tidak menentukan role. Server menyaring data sebelum mengirim ke browser.

- Sales: katalog tanpa harga beli, customer milik Sales itu, SO sendiri, invoice terkait dan laporan Sales sendiri; tidak dapat mengajukan retur melalui UI maupun API.
- Admin 1: pengadaan/PO, Retur Supplier dan persetujuan Retur Toko, serta master operasional; dapat melihat bills tetapi tidak mengotorisasi atau menyimpannya. Tidak boleh endpoint laporan keuangan, users, audit atau jurnal.
- Admin 2: otorisasi dan simpan bills, invoice/pembayaran dan master operasional; tidak boleh endpoint khusus Admin Super.
- Admin 3: checks, master SKU/customer, form Retur Toko saja. Login pertama membuka Retur. Tidak dapat melihat daftar/dokumen atau mengajukan Retur Supplier; riwayat supplier tidak dikirim dalam snapshot Admin 3. Akses dokumen customer melalui endpoint terbatas yang hanya menampilkan dokumen toko terpilih dan harga/qty yang diperlukan; tidak menerima seluruh SO/bills/invoice dalam snapshot utama.
- Admin Super: semua tindakan, users, laporan keuangan dan audit.

Admin Super bertindak dengan identitasnya sendiri, meskipun fungsi bisnis yang dijalankan adalah tugas admin lain. Audit menyimpan actor sebenarnya. Log audit hanya dapat ditambah, disertai hash berantai dan snapshot sebelum/sesudah untuk peristiwa baru. Pemilik penuh file database masih dapat mengganti seluruh database; ini bukan bukti antiubah terhadap administrator mesin. Simpan backup/audit di lokasi terpisah.

## Foto

Foto produk maksimal enam slot; customer memiliki slot KTP, NPWP dan tampak toko. Browser mengubah foto menjadi PNG, memperkecil sampai maksimal 1200 px dan 300 KB; server memeriksa signature PNG, dimensi dan ukuran. File disimpan sebagai BLOB privat dan disajikan setelah otorisasi sesi, tanpa direktori publik. Implementasi ini belum melakukan decode/re-encode gambar atau pemindaian antivirus pada server; tambahkan pemroses gambar server sebelum menerima unggahan dari pihak yang tidak dipercaya.

## Cloudflare production

Diperlukan domain yang dikelola Cloudflare dan server yang selalu aktif. Cloudflare Access opsional; team domain Access dan AUD diperlukan hanya jika Access diaktifkan. Jangan masukkan token Tunnel atau password ke GitHub.

1. Siapkan mesin Linux dengan Node 24.x, akun OS khusus `bbi`, source di `/opt/bbi`, direktori privat `/var/lib/bbi` dan `/var/backups/bbi` milik `bbi`. Sesuaikan path Node bila bukan `/usr/bin/node`.
2. Salin `deploy/bbi.env.example` ke `/etc/bbi/bbi.env`, dengan izin hanya operator dan service BBI yang perlu. Isi hostname HTTPS, issuer team dan AUD yang sebenarnya. Set database ke `/var/lib/bbi/bbi.sqlite`.
3. Buat database **kosong** untuk produksi. Jangan menjalankan `seed-test`. Buat Admin Super lewat CLI dengan environment yang sama tanpa email. Lalu buat user lain.
4. Buat aplikasi Cloudflare Access untuk seluruh hostname ERP (termasuk `/api/*` dan foto). Batasi Allow ke email user yang berwenang, aktifkan MFA melalui penyedia identitas yang dipilih. Jangan menambahkan Bypass atau `Everyone`.
5. Buat named Tunnel permanen, petakan hostname ke `http://127.0.0.1:5181`. Contoh konfigurasi ada di `deploy/cloudflared.example.yml`. Issuer/AUD pada server harus sama dengan aplikasi Access.
6. Server memverifikasi signature RS256 token `Cf-Access-Jwt-Assertion`, issuer, audience, masa berlaku serta email. Identitas akun ERP ditentukan oleh username dan password, tanpa mencocokkan email akun BBI. Token tidak valid ditolak. Jika Access dikonfigurasi, semua resource portal selain healthcheck memerlukan token. Jangan mengubah ke mode lokal untuk menghindari kegagalan login.
7. Jalankan `bbi.service` dan layanan cloudflared melalui systemd agar mulai otomatis setelah restart. Server BBI mengikat localhost saja. Jangan membuka port BBI/database langsung ke internet.
8. Aktifkan `bbi-backup.timer` dan `bbi-backup.service` setelah memeriksa path/folder. Backup harian pukul 02:00 Asia/Jakarta; simpan salinan terenkripsi di lokasi terpisah. Atur retensi dan pemberitahuan kegagalan pada sistem backup operator.

Contoh perintah operator setelah file service, folder dan environment sudah disiapkan (memerlukan hak administrator mesin):

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now bbi.service
sudo systemctl enable --now bbi-backup.timer
sudo systemctl status bbi.service
```

Source di repo tidak otomatis memasang service atau mengubah akun Cloudflare. Template harus disesuaikan dan diuji pada mesin tujuan.

Referensi resmi:
- https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/
- https://developers.cloudflare.com/tunnel/reference/origin-parameters/
- https://nodejs.org/api/sqlite.html

## Backup dan pemulihan

```sh
node server/manage.mjs backup /lokasi/backup/bbi-YYYYMMDD.sqlite
node server/manage.mjs verify /lokasi/backup/bbi-YYYYMMDD.sqlite
```

Backup memakai SQLite online backup (bukan menyalin file database hidup tanpa WAL). Verifikasi memeriksa integritas SQLite, hash audit dan keseimbangan jurnal. Backup berisi data pelanggan, dokumen dan hash password: batasi akses dan enkripsi media/backup. Database sendiri belum dienkripsi oleh aplikasi.

Uji pemulihan ke **file berbeda**, hentikan instance testing yang akan dipakai, lalu jalankan dengan `BBI_DATABASE` menunjuk salinan backup. Login, periksa transaksi dan foto, kemudian jalankan `verify`. Jangan menimpa database aktif. Untuk pemulihan produksi, hentikan layanan terlebih dahulu, simpan salinan database bermasalah beserta WAL, periksa backup, gunakan file pulihan pada path baru, ubah environment, lalu mulai layanan dan evaluasi. Jangan menggunakan file cadangan yang integritasnya gagal.

## Pemeriksaan sebelum operasional nyata

- Uji user acceptance seluruh alur dengan data fiktif dan dua browser berbeda.
- Pastikan tidak ada account superadmin testing, seluruh akun/password produksi individual, dan akun pegawai keluar dinonaktifkan.
- Jika Access dipakai, uji penolakan token tidak valid; uji role palsu, URL/API langsung dan akses foto customer Sales lain pada domain nyata.
- Persiapkan saldo awal bank, piutang, hutang dan stok melalui proses migrasi yang direkonsiliasi; portal belum memiliki importer saldo awal lengkap.
- Minta akuntan memeriksa pemetaan kategori SKU ke akun inventory/COGS/Sales dan saldo awal. Jurnal server saat ini memakai bucket internal inventory/revenue/COGS dan subakun untuk bank/expense/PPN; laporan per kategori SKU dan seluruh akun Fixed Assets/Loans belum menjadi ledger lengkap.
- Cetak/PDF portal dan dashboard baru belum identik dengan seluruh revisi tampilan demo. Uji dan setujui dokumen sebelum dipakai sebagai dokumen resmi.
- Atur monitoring, backup terpisah, uji pemulihan, dan perlindungan disk mesin.

Perubahan ini menyediakan fondasi server dan alur transaksi permanen yang dapat diuji. Ini **belum persetujuan go-live**; konfigurasi domain nyata, kesetaraan seluruh tampilan/report, migrasi saldo awal, dan pemeriksaan akuntansi masih perlu diselesaikan.

## PM2 untuk satu akun Linux

Gunakan unit pengguna ini sebagai alternatif bbi.service. Repo berada di ~/BBI- dengan Node 24 dan pm2 di /usr/bin. Siapkan ~/.config/bbi/bbi.env (izin 600) dari deploy/bbi.env.example. Isi nilai Access dan gunakan path absolut ke ~/.local/state/bbi/bbi.sqlite tanpa singkatan ~. Atur layanan asal Tunnel ke HTTP 127.0.0.1:5181 dan tetap gunakan HTTPS pada domain publik.

```sh
cd ~/BBI-
mkdir -p ~/.config/systemd/user
install -d -m 700 ~/.local/state/bbi
install -m 600 deploy/bbi-pm2.service ~/.config/systemd/user/
loginctl enable-linger "$USER"
systemctl --user daemon-reload
pm2 start server/start.mjs --name bbi --node-args="--env-file=$HOME/.config/bbi/bbi.env"
pm2 save
systemctl --user enable bbi-pm2
```

Pada database baru, buat akun superadmin dengan username dan password tanpa email.

```sh
npm run user
```

Saat boot, unit memulihkan daftar aplikasi PM2 pengguna dari ~/.pm2/dump.pm2. Jalankan pm2 save setelah mengubah daftar aplikasi. Menghentikan unit akan menghentikan semua aplikasi PM2 pengguna. Untuk mengelola BBI saja gunakan perintah berikut.

```sh
pm2 list
pm2 logs bbi
pm2 restart bbi
curl -fsS http://127.0.0.1:5181/healthz
```

Sesuaikan juga path database dan akun pada layanan backup sebelum mengaktifkan timer.

### Login tanpa email / Cloudflare Access
Login ERP memakai username dan password (wajib diisi, maksimal 256 karakter; tidak wajib 14 karakter). Email tidak dibutuhkan pada form Users atau perintah user.
Untuk production dengan login ERP saja, gunakan HTTPS APP_ORIGIN dan hapus/kosongkan CF_ACCESS_ISSUER serta CF_ACCESS_AUD. Cloudflare Tunnel tetap dapat dipakai untuk meneruskan trafik HTTPS. Jika memilih lapisan tambahan Access, isi kedua variabel tersebut; langkah konfigurasi Access di atas hanya berlaku untuk mode tambahan ini. Token Access valid tidak menggantikan password ERP.

## Katalog offline di gadget sales
1. Buka alamat ERP HTTPS yang sama di Chrome/Safari gadget sales, lalu login sebagai sales.
2. Di SKU Center, tekan **Update SKU**. Tunggu pesan bahwa katalog dan foto tersimpan.
3. Tekan **Buka katalog offline** dan simpan alamat tersebut sebagai bookmark. Setelah unduhan pertama berhasil, halaman dapat dibuka tanpa internet. Update SKU berikutnya perlu koneksi dan sesi login aktif.
4. Pengunduhan berlaku per gadget/browser/alamat ERP. Perubahan SKU/harga/foto serta penghapusan SKU tercermin setelah Update SKU berhasil. Salinan lama tetap tersedia jika unduhan gagal.
5. Katalog lokal tetap bisa dibuka setelah logout tanpa login atau internet. Login sales aktif hanya diperlukan untuk Update SKU. Data/foto hanya diperbarui saat tombol Update SKU diklik. Jangan hapus data situs atau memakai mode privat jika ingin katalog tetap tersimpan. Browser dapat membersihkan data saat ruang perangkat habis.

Server harus menyajikan `/catalog-sw.js` dan aset `/offline-catalog.*` serta `/offline-store.js` melalui HTTPS produksi. Service worker hanya menyimpan halaman katalog offline; API dan foto privat tidak di-cache sebagai respons HTTP. Foto katalog disimpan dalam IndexedDB setelah diunduh dengan sesi sales. Cloudflare Tunnel tidak memerlukan pengaturan cache khusus; gunakan alamat HTTPS produksi yang tetap.

## Sales Order saat offline
Login sebagai sales saat online sekali untuk menyiapkan customer milik sales, lalu tekan Update SKU agar katalog dan form offline tersimpan. Buka **Draft SO Offline** dari katalog atau halaman Sales Order. Isi form dan pilih **Simpan Draft · Kirim Otomatis**. Saat halaman tetap terbuka dan koneksi tersedia, draft dikirim otomatis; status menampilkan nomor SO ketika berhasil. Jika browser ditutup, pengiriman dilanjutkan setelah ERP/katalog/form offline dibuka kembali. Jika sesi berakhir, login kembali sebagai sales pemilik draft. Data yang ditolak server tetap tersimpan dengan status Perlu koreksi. Jangan menghapus data situs browser karena antrean draft berada di gadget.
