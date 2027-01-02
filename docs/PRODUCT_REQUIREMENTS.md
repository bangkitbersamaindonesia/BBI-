# BBI ERP — Product Requirements (Draft v0.1)

## Goal
A web ERP for Indonesian garment / apparel trading: inventory, purchasing, sales, vendor bills, customer invoices, payments, returns, and integrated double-entry accounting. Default language Bahasa Indonesia, timezone Asia/Jakarta, currency IDR. This document is a draft; business policy decisions remain open.

## Scope and modules
1. Master data: organization, users/roles, suppliers, customers, warehouses, locations, units, taxes, payment terms, accounts, brands, categories, product styles and SKU variants (style + color + size).
2. Inventory: multi-warehouse stock, stock movements and reservations, receiving, delivery, adjustments, counts, transfers, returns, stock valuation, reorder alerts. No negative stock by default.
3. Purchasing: purchase orders, partial goods receipts, three-way matching or controlled two-way matching, vendor bills, vendor credits/returns, accounts payable aging, partial and multiple payments.
4. Sales: sales orders, allocation, partial delivery, invoices, sales returns, credit notes, customer receipts, accounts receivable aging, partial and multiple payments.
5. Finance: chart of accounts, double-entry journals, general ledger, trial balance, P&L, balance sheet, bank/cash accounts, reconciliations, fiscal period closing and re-opening with approvals.
6. Audit/security: role-based permissions, approvals, audit trails, soft/archive master records; no silent edits to posted transactions.

## Document states
DRAFT -> CONFIRMED/APPROVED -> PARTIAL/FULFILLED -> CLOSED; CANCELLED allowed only when safe.
Bills/invoices: DRAFT -> POSTED -> PARTIALLY_PAID -> PAID; VOID/CREDIT_NOTE for reversal (avoid deleting posted records).
Every document gets unique, sequential, human-readable numbering per document type/period and organization.

## Posting principles (design decisions to validate with accountant)
- PO/SO alone normally no GL entry; they can reserve/commit stock.
- Receipt: Dr Inventory; Cr Goods Received Not Invoiced (GRNI), where perpetual-inventory model is chosen.
- Vendor bill for received merchandise: Dr GRNI (+ purchase price variance / tax as relevant); Cr Accounts Payable.
- AP payment: Dr Accounts Payable; Cr Cash/Bank.
- Delivery: Dr Cost of Goods Sold; Cr Inventory.
- Customer invoice: Dr Accounts Receivable; Cr Sales Revenue (+ output tax liability where applicable).
- AR receipt: Dr Cash/Bank; Cr Accounts Receivable.
- Returns reverse appropriate original inventory, tax and accounting impact; valuation based on linked original cost where possible.
- No journal may post unless total debits equal total credits and accounts belong to the organization.
- Costing method: weighted-average or FIFO **TBD**; define before implementing transactions.
- All reports derive from posted ledger entries; balance sheet equation must reconcile.
- Use decimal-safe currency amounts and explicit rounding, not floating-point financial math.
- Tax defaults are configurable; never hardcode a VAT percentage. Final tax and accounting treatment require local professional review.

## Data model (high-level)
Organization, User, Role, UserRole, Customer, Supplier, Warehouse, Location, ProductStyle, Color, Size, ProductVariant (SKU), Unit, PriceList, StockMovement, StockBalance (derived), StockCount, PurchaseOrder, PurchaseOrderLine, GoodsReceipt, GoodsReceiptLine, VendorBill, VendorBillLine, VendorPayment, SalesOrder, SalesOrderLine, Delivery, DeliveryLine, CustomerInvoice, CustomerInvoiceLine, CustomerPayment, SalesReturn, PurchaseReturn, CreditNote, BankAccount, Account, FiscalPeriod, JournalEntry, JournalLine, Allocation, AuditLog, Attachment.

All business transaction tables must reference organization_id, created_at, updated_at and relevant creator/poster user. Financial postings and stock movement histories should be append-only with reversal records.

## Minimum workflows / acceptance criteria
- Create product style with color/size SKU matrix; see stock per warehouse and SKU.
- PO -> partial/full receipts -> bill -> partial/full payments, with AP and inventory correct.
- SO -> partial/full delivery -> invoice -> partial/full receipts, with AR, revenue, COGS and inventory correct.
- Sales and purchase returns correctly refer to original docs and support credit/refund.
- P&L and balance sheet reconcile against trial balance and journal activity for date/period.
- Validate no overselling, prevent duplicate posting/payment, handle concurrency and idempotency.
- Basic permission split for sales, purchasing, warehouse, accounting, manager, admin.
- Automated tests cover unit prices, discounts, taxes, partial payments, returns, journal balancing, and stock costing.

## Suggested technology
Existing Vite vanilla JS is a temporary starter only. For production, propose React + TypeScript + Vite frontend, Node.js TypeScript backend (e.g. NestJS), PostgreSQL, Prisma/Drizzle, migrations, robust API validation, and server-side transaction boundaries. Compare tradeoffs before migration. Never expose database credentials or secrets in GitHub.

## Roadmap
Phase 0: define business requirements, chart of accounts, accounting policies, flows and roles; design UX and relational schema.
Phase 1: authentication/roles, companies, customers, suppliers, product variants, warehouses, inventory.
Phase 2: PO -> receipt -> bill -> vendor payments and returns.
Phase 3: SO -> delivery -> invoice -> customer receipts and returns.
Phase 4: GL and automated postings, reconciliation, P&L, balance sheet, aging reports.
Phase 5: dashboards, PDF/Excel exports, tests, security hardening, backups, deployment.

## Questions before production implementation
- One company or several? One or multiple warehouses?
- Are sales wholesale/B2B, retail, marketplaces, or all?
- Cost accounting: weighted average or FIFO? Opening stock and opening balances?
- Tax registration/status and required invoice format / e-Faktur integration?
- Currency other than IDR? Discount terms, prepayments, shipping/landed costs?
- Approval matrix, roles, branch separation, payroll/manufacturing scope?


## Confirmed BBI workflow revision — 2026-12-01

- Admin 1 reviews/edits and authorizes POs. Authorized POs produce unposted supplier bill drafts for Admin 2.
- Status PO otomatis menjadi **Selesai** setelah bills terkait diotorisasi dan disimpan Admin 2, termasuk pengiriman sebagian dengan loss sales. Perubahan status dan riwayat nomor bills tersimpan atomik bersama bills/stok; kegagalan validasi tidak menutup PO. Selesai bukan berarti bills telah lunas. Respons tanpa barang/bills tetap memakai status tidak tersedia/loss sales.
- Admin 2 may add/remove SKU lines and edit bill quantities/prices, then must explicitly authorize before saving. Posting atomically records Accounts Payable and receives actual billed quantities into Gudang Lebak. Shortages against the authorized PO become loss sales. Preserve the PO original planned warehouse.
- Customer invoice draft retains SO SKU/qty. Purchase-price reference comes from saved bills linked to the SO; if unavailable for a SKU, use its most recent saved bill through invoice date, then master purchase price. Apply confirmed R/P/HK thousand-rounded sale-price rules. Preserve price-reference snapshots on issued invoices; inventory COGS remains weighted average.

## Confirmed customer invoice revision — 2026-12-01

- Sales SO immediately exposes an unposted customer invoice draft to Admin 2. Admin 2 can add/remove/change SKU, increase/decrease qty and edit integer rupiah prices. R/P/HK from saved bills remain initial prices, not forced overrides of Admin 2 corrections.
- Explicit Admin 2 authorization and ready-to-ship confirmation are required before atomic invoice/Accounts Receivable posting. Deduct actual quantities from Gudang Lebak only, protecting stock reserved for other SOs. Reject the whole operation on insufficient free Lebak stock; never silently draw from Kediri/Besar or allow negative stock. Preserve the original SO and all previously posted invoice records.

## Confirmed return-entry revision — 2026-12-01

- Admin 3 submits customer and supplier returns in a standalone Retur workspace. Remove return-entry forms from Sales; Sales/Admin 1/Admin 2 cannot submit returns. Admin 1 retains physical verification and approval, with Super Admin oversight.
- Party selection filters the source invoice/bill dropdown. Show every document SKU and original post-discount unit price. Require line checkboxes before enabling quantity edits and accept checked lines only. Bound quantities by unreturned entitlement including pending requests. Preserve original documents and post credits/movements only after approval.
- Approved customer return value appears as **Barang retur** on invoice display and print/PDF, reducing the net invoice and Accounts Receivable with existing tax reversal rules. Supplier approval reduces stock and Accounts Payable.

## Supplier-return access correction — 2026-12-01 (supersedes return-entry roles above)

- Admin 3 submits customer returns only. Admin 1 submits supplier returns only, with Super Admin oversight. Admin 3 must not access supplier-return party lists, bills/lines, creation commands or supplier return history.
- Admin 1 selects supplier, then a filtered source invoice/bill. Display all source SKU lines with original discounted purchase prices; check a SKU before enabling quantity correction, bounded by unreturned entitlement.
- After explicit confirmation that goods were returned and the supplier agreed to reduce the bill, Admin 1 saves and approves the supplier return in one atomic operation. Stock and Accounts Payable decrease once. Invalid submissions cannot leave partial requests, movements or credits.
- Bills display and print/PDF show **Barang retur**, net bill value, adjusted PPN and remaining payable. Original posted bills and journals remain unchanged; append return credit records. Customer return approval by Admin 1 remains unchanged.

## Customer overdue credit hold — 3 Desember 2026
- Penerbitan invoice baru diblokir jika customer yang sama memiliki invoice dengan dueDate sebelum hari ini (Asia/Jakarta) dan sisa piutang positif. Berlaku juga ketika Admin Super menjalankan tindakan penerbitan; tidak ada bypass.
- Sisa piutang memakai perhitungan settlement resmi: pembayaran, retur yang disetujui beserta penyesuaian pajak, dan write-off. Invoice jatuh tempo hari ini belum termasuk terlambat.
- Draft dapat diedit. Saat penerbitan ditolak, pop-up menampilkan nama customer, nomor invoice, tanggal jatuh tempo, sisa tiap tagihan, dan total tunggakan. Penolakan tidak mengubah stok, piutang, atau jurnal.
- Pemeriksaan wajib di server memakai tanggal aktual, sehingga tanggal invoice yang dimundurkan tidak melewati blokir. Setelah tunggakan selesai, invoice baru dapat diterbitkan.

## Akses halaman Invoice
- Halaman Invoice (daftar, draft, detail, penerbitan dan cetak/PDF) hanya untuk Admin 2 dan Admin Super. Admin 1 tidak menerima daftar invoice lengkap dari API state.
- Data terbatas untuk proses retur toko dan otorisasi retur tetap tersedia lewat form retur sesuai perannya. Laporan penjualan Sales tetap terbatas pada Sales yang bersangkutan.

## Pembayaran dari detail Invoice
- Admin 2 / Admin Super dapat membuka Invoice lalu klik Bayar di sebelah Cetak / PDF. Form menampilkan customer, sisa tagihan, tanggal, akun bank, referensi unik dan jumlah pembayaran.
- Pembayaran penuh atas sisa tagihan menandai invoice LUNAS. Untuk pembayaran kurang dari sisa, wajib memilih radio Write-off atau Catat sebagai piutang.
- Write-off memerlukan alasan, menghapus sisa piutang dan membukukan biaya Write Off (pengurang laba); status SELESAI · WRITE-OFF membedakannya dari pembayaran penuh. Pilihan piutang mempertahankan sisa untuk ditagih. Bank hanya bertambah sebesar uang yang diterima.
- Akun EXP-BAD-DEBT sebelumnya bernama toko tidak bayar ditampilkan sebagai Write Off melalui migrasi versi 3 dengan audit, mempertahankan identitas akun dan jurnal lama. Tidak membuat biaya ganda.

## Pembayaran dari detail Bills Supplier
- Admin 2 / Admin Super membuka Bills → Buka → Bayar, di sebelah Cetak / PDF Bills. Jumlah memakai sisa hutang setelah retur, pembayaran sebelumnya, dan write-off.
- Pembayaran penuh menandai bills LUNAS. Pembayaran sebagian wajib memilih radio Write-off atau Catat sebagai utang. Write-off wajib alasan; status SELESAI · WRITE-OFF agar dibedakan dari uang yang benar-benar dibayar.
- Catat sebagai utang mempertahankan sisa di Accounts Payable. Write-off mengurangi AP dan menambah laba lewat akun Income Write Off Supplier. Bank hanya berkurang sebesar pembayaran aktual; tidak mengubah stok, biaya persediaan atau COGS.
- Akun INCOME-AP-WRITEOFF, sebelumnya bernama misc expenses, menjadi Write Off Supplier melalui migrasi versi 4 dengan audit. Identitas akun, kategori Income, dan jurnal lama dipertahankan. Akun biaya Write Off customer tetap terpisah karena dampak labanya berlawanan.

## Reports — akses dan laporan keuangan
- Seluruh endpoint dan halaman laporan, termasuk Sales Report, hanya untuk Admin Super. Menggantikan izin laporan sales sebelumnya.
- Financial mempunyai dua pilihan terpisah: Balance Sheet (saldo kumulatif per tanggal akhir) dan Profit & Loss (mutasi selama periode).
- Laporan ditampilkan dengan nama perusahaan, judul, tanggal/periode, mata uang Rupiah, kolom periode pembanding, kelompok akun, subtotal dan total. Neraca menampilkan aset, liabilitas dan ekuitas; P&L menampilkan pendapatan, HPP, laba kotor, beban operasional, pendapatan lain dan laba bersih.
- Nilai berasal dari pencatatan ledger yang didukung sistem, tanpa mengarang saldo kategori yang belum diposting.
- Cetak / PDF membuka dialog cetak browser, mencetak laporan saja pada A4 portrait; pilih Save as PDF untuk menyimpan.

## Customer · A/R Aging Summary — format laporan
- Judul tengah Bangkit Bersama Indonesia, A/R Aging Summary dan As of tanggal pilihan. Satu baris per customer, urutan alfabetis.
- Kolom Current, 1 - 30, 31 - 60, 61 - 90, > 90, TOTAL; total setiap kolom dan keseluruhan di baris TOTAL bawah.
- Nominal menggunakan pemisah ribuan Indonesia dan dua desimal tanpa awalan Rp per sel; kredit negatif tetap ditampilkan. Umur dihitung dari jatuh tempo dan saldo historis sesudah pembayaran, retur dan write-off sampai tanggal laporan. Invoice tanpa dueDate memakai tanggal invoice dan diberi catatan.
- Cetak / PDF hanya mencetak laporan, A4 landscape untuk memuat seluruh kolom. Akses tetap khusus Admin Super.

## Vendor · A/P Aging Summary — format laporan
- Mengikuti format A/R Aging Summary dengan judul Bangkit Bersama Indonesia, A/P Aging Summary, As of tanggal pilihan; satu baris per vendor secara alfabetis.
- Kolom Current, 1 - 30, 31 - 60, 61 - 90, > 90, TOTAL, serta total per kolom di bagian bawah. Format angka Indonesia dua desimal, kredit supplier negatif tetap ditampilkan.
- Saldo dihitung dari bills dan penyesuaian PPN, pembayaran, retur supplier serta write-off sampai tanggal As of. Bills tanpa dueDate memakai tanggal bills dengan catatan.
- Filter satu tanggal As of, Cetak / PDF A4 landscape, akses tetap hanya Admin Super.

## Customer · Average Days to Pay — detail tahun buku
- Format mengikuti contoh: judul perusahaan, Average Days to Pay, All Transactions; kelompok per nama toko/customer, daftar invoice tahun buku dari 1 Januari sampai tanggal laporan (default tahun ini, kalender Asia/Jakarta).
- Kolom Type, Due Date, Num, Memo, Account, Amount, Date, Paid Date, Avg Days to Pay. Baris total per customer dan TOTAL seluruh laporan menampilkan jumlah nominal invoice serta rata-rata hari.
- Nominal adalah nilai invoice asli termasuk PPN; Total Amount mencakup seluruh invoice tahun buku, termasuk yang belum lunas. Invoice belum lunas ditampilkan dengan Paid Date Belum lunas dan hari kosong. Write-off diberi label tersendiri dan tidak dianggap pembayaran.
- Rata-rata adalah rata-rata aritmetika jumlah hari dari tanggal invoice sampai pembayaran yang melunasi (bukan dari dueDate, bukan rata-rata antar customer, bukan pembobotan nominal). Pembayaran cicilan memakai tanggal pembayaran terakhir yang mencukupi setelah retur sah saat itu. Write-off dan retur tanpa pembayaran tidak dihitung sebagai lunas dalam statistik.
- Transaksi setelah tanggal laporan diabaikan. Catatan menjelaskan dasar total dan jumlah invoice lunas yang masuk rata-rata. Akses hanya Admin Super, Cetak / PDF A4 landscape.

## Koreksi Average Days to Pay — write-off sebagai pelunasan
- Menggantikan aturan pengecualian write-off pada statistik sebelumnya: invoice dengan sisa dihapus buku dianggap lunas untuk Average Days to Pay. Tanggal write-off yang menutup seluruh sisa dipakai sebagai Paid Date, termasuk write-off tanpa pembayaran tunai.
- Lama pelunasan = tanggal pelunasan tersebut dikurangi tanggal invoice. Invoice ini masuk jumlah invoice lunas dan rata-rata per customer serta keseluruhan.
- Laporan menampilkan tanggal Paid Date beserta penanda Lunas · Write-off. Catatan akuntansi dan nominal uang diterima tetap terpisah dari biaya write-off; jurnal lama tidak diubah.
- Laporan historis sebelum tanggal write-off tetap menunjukkan belum lunas, kecuali sebelumnya telah dilunasi pembayaran. Write-off sebagian yang belum menutup saldo belum dihitung lunas.

## Pembayaran kurang bayar PPN — Admin 2
- Halaman operasional Kurang Bayar PPN hanya Admin 2 / Admin Super: posisi PPN Masukan, PPN Keluaran, total setoran, sisa kurang bayar dan riwayat. Laporan/Accounting tetap khusus Admin Super.
- Bayar PPN: tanggal setoran, akun bank aktif, rupiah bulat positif, referensi/NTPN unik dan catatan. Maksimal setoran sebesar kurang bayar pada tanggal transaksi; tanggal tidak boleh di masa depan.
- Memakai jurnal setoran PPN yang sudah ada: debit PPN-OUT, kredit bank. Saldo PPN negatif bertambah menuju nol, hutang PPN berkurang dan bank berkurang. Total setoran PPN bertambah. Tidak menggandakan beban tax expense atau laba.
- Transaksi dicatat sebagai check setoran PPN dengan aktor Admin 2 sebenarnya, audit dan idempotensi server; stok dan jurnal lama tetap.

## Pembuatan user tanpa email
- Form Users dan perintah operator tidak meminta email. Akun baru dapat dibuat dengan username, nama, peran, password dan status aktif.
- Email bukan syarat pembuatan akun, termasuk pada konfigurasi production. Metadata email lama tetap dipertahankan ketika user diedit tanpa field email.
- Pemeriksaan identitas Cloudflare Access tetap berlaku; akun yang dipakai di lingkungan tersebut masih memerlukan pemetaan identitas yang cocok melalui konfigurasi/operator sebelum dapat login. Perubahan ini tidak menonaktifkan proteksi Access.

## Koreksi kebijakan password dan email Cloudflare
- Tidak ada batas minimal 14 karakter: password minimal 1 karakter, maksimal 256; kosong ditolak untuk user baru. Password tetap disimpan sebagai hash scrypt dan penggantian mencabut sesi.
- Pembuatan dan login user tidak memerlukan email atau kecocokan email Cloudflare. Login ERP menggunakan username dan password.
- HTTPS tetap wajib pada mode production. Cloudflare Access opsional: kosongkan kedua CF_ACCESS_ISSUER dan CF_ACCESS_AUD untuk memakai login ERP tanpa Access. Jika salah satu diisi, keduanya wajib; token tetap diverifikasi ketika Access diaktifkan.
- Menggantikan persyaratan email individual/Access wajib dan panjang password 14 karakter pada dokumentasi sebelumnya. Tidak mengubah hak akses role, CSRF, pembatasan percobaan login, atau audit.

## Nota Order untuk Sales
- Form SO mengikuti contoh nota kertas: identitas BBI Surabaya, nomor/tanggal, Cash/Tempo, Ekspedisi, Note 1/2, identitas toko/customer, alamat, Telp/WA, serta tanda nama Pemesan dan Sales Marketing.
- Artikel / Nama Barang dan Jumlah Barang ditampilkan dalam dua tabel berdampingan pada layar lebar dan satu kolom pada HP. Satuan pcs/lusin/kodi/gros tetap dinormalisasi ke pcs.
- Harga dan ringkasan nominal disembunyikan secara default. Checkbox Tampilkan Harga menampilkannya; cetak/PDF nota mengikuti pilihan tersebut. Daftar SO Sales juga menyembunyikan nominal.
- Sales memilih tempo Cash/Net 14/Net 30/Net 60 (awalnya mengikuti customer), opsi invoice A/B dan diskon 0–100% maksimal dua desimal. Nilai ini tersimpan pada SO dan menjadi nilai awal draft invoice Admin 2; tempo SO menentukan jatuh tempo invoice dan diskon SO dipakai jika penerbitan tidak memberi override.
- Opsi A/B tetap ditentukan oleh Sales, harga katalog ditentukan server, otorisasi invoice tetap Admin 2. Harga SO asli tidak diubah oleh diskon; diskon diterapkan sekali ketika invoice diposting.
- Save tetap menyimpan SO secara atomik, mengecek seluruh gudang, serta membuat draft PO hanya untuk kekurangan. Metadata baru kompatibel dengan SO lama tanpa migrasi data.

## Gudang tunggal — Gudang Lebak
- Gudang Lebak (id lebak) adalah satu-satunya gudang operasional. Kediri dan Besar tidak tersedia pada form, validasi, PO, penerimaan, invoice, retur atau pengecekan stok SO baru.
- Migrasi versi 5 menggabungkan stok per SKU dan reservasi ke Lebak tanpa mengubah total pcs maupun nilai persediaan. Target draft PO dan retur supplier belum disetujui dialihkan ke Lebak.
- Riwayat dokumen terposting, jurnal dan audit lama dipertahankan. Perpindahan saldo gudang dicatat sebagai mutasi penggabungan dan audit migrasi, bukan penjualan/pembelian baru.
- Migrasi atomik dan hanya sekali. Backup database lokal dibuat sebelum penerapan. Data demo baru juga menggunakan Lebak saja.

### SKU Center
Fitur Barang baru datang dihapus seluruhnya: tidak ada tombol, penandaan manual, filter usia 30 hari, maupun daftar SKU baru di API/katalog offline. SKU Center menampilkan katalog produk, dengan Update SKU dan akses offline untuk sales. Tanggal pembuatan SKU tetap menjadi metadata riwayat produk.

### Rekening invoice opsi B
Admin 2 wajib memilih rekening sebelum menerbitkan invoice opsi B: DANNY (rekening lama 3637-222-999) atau HERRY (BCA, 0334374170, HERRY TJANDRA). Detail rekening disalin ke invoice saat terbit agar cetakan historis tidak berubah. Invoice opsi B lama tanpa pilihan tetap memakai DANNY. Opsi A tetap menggunakan rekening perusahaan. Ini adalah rekening tujuan yang tercetak; penerimaan pembayaran tetap memilih akun bank pada form pembayaran.

### Katalog SKU offline untuk sales
- Sales memilih Update SKU saat online untuk menyimpan SKU, nama, size/warna, harga jual dan hingga 6 foto per SKU di IndexedDB browser perangkat. Tidak menyimpan harga beli, kredensial, customer, SO, atau data keuangan.
- Endpoint katalog memerlukan sesi aktif role sales. Update mengganti snapshot hanya setelah seluruh SKU/foto berhasil diunduh dan identitas sesi diperiksa ulang. Kegagalan unduh/kuota menyisakan katalog sebelumnya. Update dan logout antar-tab diserialkan bila Web Locks tersedia.
- Halaman /offline-catalog.html dan asetnya disimpan service worker; jika server tidak dapat dijangkau saat membuka alamat ERP, yang tampil hanya katalog offline. Respons API dan lampiran privat tidak dimasukkan ke cache service worker. Foto berada dalam snapshot katalog lokal.
- Katalog lokal tetap dapat dibuka tanpa login, termasuk setelah logout dan saat offline, sesuai permintaan pemilik. Hanya data katalog sales yang sudah diunduh tersedia. Login sales aktif dan internet diperlukan hanya untuk Update SKU. Logout tetap menutup akses transaksi ERP dan tidak menghapus/mengunci katalog. Logout offline menandai sesi untuk ditutup saat koneksi kembali; Update SKU tidak menggunakan sesi yang menunggu logout. Data/foto hanya diganti ketika Update SKU berhasil.
- Memerlukan HTTPS produksi atau localhost, browser dengan service worker/IndexedDB, dan ruang penyimpanan cukup. Update dilakukan per perangkat dan per alamat ERP. Browser mode privat/penghapusan data situs dapat menghapus salinan. Bookmark alamat katalog agar mudah dibuka; katalog offline menampilkan waktu update terakhir, pencarian dan halaman 12 SKU.

### Tampilan katalog ringkas
SKU Center online dan katalog offline menampilkan daftar foto kecil/ikon gambar di kiri, kode SKU dan nama barang di kanan. Ikon membuka tampilan foto lebih besar untuk sales. SKU tanpa foto tetap memiliki ikon dengan keterangan belum ada foto. Data harga dan size/warna tetap disimpan untuk proses terkait, tetapi tidak menjadi kolom dalam daftar ringkas ini. Perubahan tampilan tidak mengunduh ulang snapshot katalog lokal.

### Checklist katalog ke draft Sales Order
Sales dapat mencentang SKU dalam daftar online maupun offline dan menekan Buat Draft SO. Pilihan unik disimpan sebagai draft lokal berisi SKU dengan qty awal 1 pcs, tanpa customer, harga atau transaksi. Di katalog offline, pilihan tetap berlaku lintas pencarian/halaman dan tombol Buka Draft SO melanjutkan ke ERP saat online; login sales diperlukan untuk membuka form SO. SKU dicek ulang terhadap katalog server sebelum dimasukkan ke form. Sales melengkapi customer, qty, tempo, opsi invoice dan diskon. Form memakai harga katalog terkini dan baru membuat SO, alokasi serta draft PO setelah Save melalui otorisasi server yang sudah ada. Draft lokal tidak mengubah stok/ledger; hanya dihapus setelah SO berhasil disimpan dan id draft masih cocok.

### Qty dan satuan pada checklist katalog
Setelah SKU dicentang, sales dapat mengisi Qty bulat positif dan satuan pcs/lusin/kodi/gros langsung di katalog online atau offline. Nilai awal 1 pcs. Qty dan satuan dipertahankan ketika pencarian/paginasi katalog offline berubah, disimpan bersama draft lokal, dan dibawa persis ke form SO tanpa direset menjadi 1 pcs. Validasi menolak Qty kosong, nol, negatif, pecahan, satuan tidak dikenal, serta konversi pcs di luar batas bilangan aman. SKU tidak dicentang tidak ikut draft.

### Form SO offline dan pengiriman otomatis
- Sales yang sudah login online menyiapkan katalog dan cache customer miliknya. Form /offline-order.html menggunakan data lokal untuk mengisi customer, SKU, qty/satuan, tempo, opsi invoice, diskon dan catatan saat offline.
- Simpan Draft menyimpan payload lengkap dalam antrean IndexedDB terpisah per id sales, dengan id permintaan stabil. Katalog publik setelah logout tetap bisa dibuka, tetapi cache customer dan antrean SO hanya dibuka dalam konteks sales yang sebelumnya aktif; logout mengunci konteks SO tanpa menghapus draft.
- Ketika halaman ERP/katalog/form offline terbuka, sinkronisasi berjalan saat halaman dibuka, jendela aktif, koneksi kembali dan setiap 15 detik. Memerlukan sesi server sales yang masih aktif dan cocok dengan pemilik draft. Jika sesi berakhir, login kembali sebagai pemilik untuk melanjutkan. Tidak menjanjikan pengiriman saat browser ditutup atau sistem menghentikan halaman di latar belakang.
- Server memvalidasi customer milik sales, SKU, harga katalog terkini dan hak akses sebelum atomik membuat SO serta reservasi/draft PO kekurangan. Offline Save tidak mengubah stok server sampai sinkronisasi berhasil. Respons command mencantumkan nomor SO untuk status lokal.
- Permintaan diulang dengan id dan payload yang sama setelah koneksi putus, termasuk jika respons hilang setelah commit. Idempotensi server mencegah SO/draft PO ganda. Konflik revision tetap pending; kesalahan data definitif ditandai Perlu koreksi, tidak dibuang. Koreksi menghasilkan draft pengganti dengan jejak draft sebelumnya. Status lokal: Menunggu sinkronisasi, Terkirim ke ERP, Perlu koreksi.
- Tidak menyimpan password/token CSRF dalam antrean. Customer privat tidak dimasukkan dalam cache service worker; hanya konteks lokal khusus sales. Perubahan ini menggantikan ketentuan lama bahwa draft dari katalog hanya dapat dilengkapi online.

### Akses Sales Order
Halaman, pembacaan dokumen SO, pembuatan, edit dan hapus SO hanya untuk Sales (milik sendiri) dan Superadmin. Admin 1/2/3 tidak mendapat menu atau data dokumen SO di state API. Admin 1 tetap menangani PO kekurangan yang dibuat otomatis; Admin 2 menerima metadata draft invoice terpisah dan acuan barang/harga melalui alur Invoice yang telah diotorisasi. Tidak mengubah akses PO, bills, invoice dan retur. Halaman awal Admin 1 menjadi Purchase Order, Admin 2 Invoice, Admin 3 Retur.

### Edit existing SKU untuk seluruh user
Tombol Edit SKU berada di toolbar SKU Center, setelah Tambah SKU bagi admin, dan tersedia juga bagi sales. User memilih kode SKU existing lalu membuka form edit. Kode SKU tidak dapat diganti untuk menjaga referensi transaksi. Semua user aktif dapat mengedit nama, size, warna, satuan dan keterangan melalui tindakan product.edit yang diaudit. Sales tidak menerima harga beli dan tidak dapat mengubah harga/stok; admin memakai validasi harga yang berlaku. Edit metadata tidak mengubah saldo stok, timestamp pembuatan atau transaksi historis. Harga jual lama dipertahankan jika harga beli tidak berubah; perubahan harga beli admin mengikuti aturan R yang sudah ada. Hak create/delete SKU tetap admin dan Superadmin.

### Foto di form Edit SKU
Form Edit SKU menyediakan enam posisi foto untuk semua user aktif yang memiliki product.edit, termasuk sales. Upload tambahan mengisi posisi kosong berikutnya secara atomik; posisi 1 (foto pertama) menjadi ikon katalog online dan foto utama katalog offline. Posisi yang sudah terisi dapat diganti tanpa menambah jumlah foto. Maksimal 6 foto; server menolak foto ketujuh.
Foto JPG/PNG/WebP asal maksimal 15 MB diperkecil di browser menjadi PNG maksimal sisi panjang 1200 px dan maksimal 300 KB, kemudian server memeriksa batas tersebut. Upload langsung tersimpan terpisah dari Simpan metadata SKU. Id unggahan stabil mencegah foto ganda saat respons jaringan hilang dan dicoba ulang. Urutan slot konsisten pada API, katalog dan preview. Katalog offline hanya memperoleh perubahan foto saat Update SKU diklik.

### Status Printed pada PO
Setelah Siap dikirim, klik Print / Simpan PDF di halaman cetak oleh Admin 1, Admin 2 atau Superadmin mencatat status Printed beserta waktu dan pelaku lewat command server yang diaudit. Membuka preview saja tidak mengubah status. Printed menandakan tombol cetak diklik, bukan bukti printer/PDF berhasil (dialog bisa dibatalkan). Cetak ulang tidak menurunkan Selesai atau menggandakan transisi. Draft bills tetap tersedia untuk PO Printed; otorisasi dan simpan bills Admin 2 mengubahnya menjadi Selesai.

### Akses Bills Admin 1
Menu dan halaman Bills hanya Admin 2 dan Superadmin. Admin 1 tidak menerima daftar bills melalui state API, tetapi tetap dapat memilih bills dan SKU yang diperlukan melalui form Retur supplier dengan validasi peran server. Hak PO dan cetak PO Admin 1 tetap tersedia.

### Akses Payments Admin 1
Menu dan halaman Payments hanya Admin 2 dan Superadmin. Admin 1 tidak memiliki tombol maupun akses halaman pembayaran; command payment.record tetap dibatasi di server untuk Admin 2 dan Superadmin. Hak PO dan retur supplier Admin 1 tetap tersedia.

### Tata letak form Invoice
Form dan detail Invoice mengikuti contoh dokumen: toolbar fungsi ERP, identitas customer, tanggal/nomor, alamat tagihan/kirim, SO sumber, tempo dan sales, tabel quantity/SKU/deskripsi/U/M/harga/subtotal, serta ringkasan nilai dan sisa tagihan. Draft tetap berasal dari SO, quantity dalam pcs; harga/SKU/qty dapat dikoreksi Admin 2 sebelum otorisasi. Nomor invoice dibuat saat penyimpanan. Opsi A/B mengikuti SO, diskon dan rekening mengikuti aturan yang sudah ada. Toolbar hanya menyediakan cari/navigasi invoice, pilihan draft SO, otorisasi & simpan, kembali, cetak/PDF dan bayar sesuai tahap dokumen. Tidak menampilkan email, copy, delete invoice terbit, memorize, pending, attachment, online payments, tax selector per baris atau fitur lain yang belum didukung. Invoice terbit tetap immutable; pembayaran/retur melalui proses terpisah. Tidak mengubah transaksi, posting atau kebijakan pajak.

### Save Invoice dan penyelesaian PO terkait
Tombol Otorisasi dan Save pada draft invoice Admin 2 menjalankan otorisasi/penerbitan yang sudah ada, dengan konfirmasi siap kirim dan otorisasi tetap wajib. Setelah berhasil, PO terotorisasi yang terkait SO invoice menjadi Selesai disertai riwayat nomor invoice; seluruhnya atomik bersama stok dan piutang. PO draft belum diotorisasi tidak ditutup. Prasyarat respons supplier dan penerimaan barang yang sudah berlaku tetap wajib sebelum invoice diterbitkan; status selesai tidak berarti bills lunas. Invoice terbit tetap immutable, bukan edit langsung jurnal lama.

### Setelah Otorisasi dan Save Invoice
Setelah penerbitan berhasil, langsung buka detail invoice tersimpan dengan tombol Cetak / PDF dan Bayar. Bayar mengisi tanggal, nominal, bank penerima dan referensi. Kekurangan wajib pilih Write off (biaya Write Off, mengurangi laba) atau Hutang (sisa tetap piutang customer, invoice belum lunas). Pembayaran penuh berstatus LUNAS; setelah simpan pembayaran detail invoice terbuka kembali dengan saldo/status terbaru. Write-off tetap berpenanda tersendiri untuk audit.

### Setelah otorisasi dan simpan Bills
Langsung buka detail bills tersimpan dengan Cetak / PDF dan Bayar. Pembayaran memakai tanggal, nominal, bank dan referensi; kekurangan wajib pilih Write off (Write Off Supplier positif/penambah laba) atau Hutang (sisa AP tetap, bills belum lunas). Pembayaran penuh berstatus LUNAS. Setelah simpan pembayaran tampilkan ulang detail dan saldo terbaru. Respons supplier tanpa barang tetap mencatat loss sales tanpa membuat bills kosong.

### Loss Sales customer — SO dibanding invoice final
Saat invoice diotorisasi, simpan snapshot per SKU SO yang hilang atau qty-nya berkurang: qty SO, qty invoice, qty gagal kirim dalam pcs, harga SO asli, nilai rupiah (qty gagal × harga SO), nama/varian. Nilai sebelum PPN, tidak memakai harga invoice yang sudah dikoreksi/diskon. SKU tambahan tidak menghapus kegagalan SKU asli. Snapshot atomik bersama invoice, tidak terduplikasi saat retry. Reports khusus Superadmin menyediakan Loss Sales · SO vs Invoice, ringkasan per SKU dan detail SO/invoice/customer/sales serta cetak/PDF. Laporan ini tidak menjumlah ulang kekurangan supplier, tidak menjadi biaya jurnal; retur sesudah invoice bukan kegagalan kirim awal. Invoice lama tanpa snapshot dihitung dari SO tersimpan yang terkait bila tersedia.

### Filter laporan Loss Sales
Laporan SO vs Invoice, termasuk contoh simulasi, menyediakan dropdown Nama sales, Nama toko/customer dan SKU, pilihan Semua dan Reset filter. Filter bekerja bersamaan (AND) dalam periode laporan yang sudah dipilih. Total qty/nilai, ringkasan SKU, rincian dan cetak/PDF mengikuti hasil filter; pilihan aktif tercantum dalam laporan cetak. Tidak mengubah snapshot atau transaksi sumber; akses laporan tetap khusus Superadmin.

## Retur tanpa dokumen asal — nota kredit saldo berjalan (menggantikan pemilihan invoice/bills)
- Admin 3 mengajukan retur toko dari customer master dan SKU master tanpa invoice asal. Pilih A dengan PPN mengikuti rumus A yang sudah dikonfirmasi, atau B tanpa PPN. Harga retur mengikuti harga jual master saat pengajuan; qty dan harga disnapshot. Admin 1 memeriksa fisik dan menyetujui/menolak. Hanya persetujuan yang menerbitkan nota kredit dan menambah stok Gudang Lebak.
- Admin 1 membuat retur supplier dari supplier/SKU master tanpa bills asal. Harga mengikuti harga beli master saat pengajuan; nominal PPN diisi sesuai kesepakatan supplier, boleh nol. Konfirmasi barang dikembalikan dan nilai disepakati wajib; simpan menerbitkan nota kredit dan mengurangi stok bebas Lebak. Superadmin mengawasi kedua alur. Retur dan jurnal lama tetap dipertahankan.
- HPP/persediaan retur tanpa dokumen asal menggunakan biaya rata-rata persediaan saat persetujuan (jika qty nol, harga beli master sebagai dasar masuk); berbeda dari harga jual/beli nominal nota. Retur supplier tidak mengambil stok yang telah dialokasikan ke SO lain.
- Nota kredit mempunyai nomor, pihak, tanggal, rincian SKU/qty/harga, nilai barang, PPN, total, pelaku, saldo belum terpakai dan jejak persetujuan. Cetak/PDF tersedia. Saldo customer tidak boleh dipakai pihak lain atau menjadi saldo supplier, dan sebaliknya.
- Draft invoice/bills menampilkan estimasi potongan. Saldo tidak dikonsumsi oleh preview; saat dokumen diotorisasi, sistem mengalokasikan saldo nota tertua yang tanggalnya tidak melebihi tanggal dokumen, maksimal jumlah tagihan. Sisa dibawa ke dokumen berikutnya. Nota terbit setelah invoice/bills lama tidak otomatis diterapkan ke tagihan lama.
- Penerbitan nota membukukan penyesuaian retur dan PPN satu kali. Alokasi pada dokumen berikutnya adalah penyelesaian saldo AR/AP, bukan pengurangan penjualan/pembelian/PPN kedua kali. Ledger append-only, otorisasi, stok, valuasi dan alokasi terikat transaksi server; retry idempotent. Nota tidak mengirim pembayaran bank.
- Aging dan saldo pihak memasukkan nota yang belum terpakai sebagai kredit negatif dan memperhitungkan alokasi menurut tanggal laporan. Invoice/bills baru menampilkan Potongan nota kredit; Bayar memakai sisa sesudah kredit, dan dokumen yang habis tertutup kredit berstatus LUNAS. Blokir invoice karena tunggakan lama tetap berlaku; kredit baru tidak diam-diam menutup tunggakan lama.
- Migrasi versi 8 menginisialisasi creditNotes dan creditApplications tanpa mengubah retur, dokumen atau jurnal terdahulu.

## PO supplier A/B dan pengeluaran setoran PPN
- Admin 1 memilih Opsi PO A (dengan PPN) atau B (tanpa PPN) ketika menyimpan draft PO. A memakai rumus DPP nilai lain2 dan PPN yang sama dengan invoice A yang telah disepakati. Preview/cetak PO menunjukkan nilai setelah diskon, DPP/PPN untuk A, dan jumlah PO. PO tidak memposting pajak atau jurnal.
- Draft bills membawa opsi PO. Ketika Admin 2 mengubah SKU/qty/harga, PPN dihitung ulang dari nilai bills aktual: A menjadi PPN Masukan, B nol. Server menghitung PPN, bukan mempercayai field yang dimanipulasi browser. PPN dibukukan hanya ketika bills diotorisasi/disimpan. PO/bills lama tanpa opsi tetap mempertahankan isian PPN historis; tidak dihitung ulang.
- Invoice customer A tetap PPN Keluaran. Kurang bayar dihitung dari keluaran dikurangi masukan dan penyesuaian retur/setoran yang sudah ada. Pembayaran PPN mengurangi bank dan melunasi posisi PPN; tidak menggandakan beban laba rugi.
- Kesepakatan setelah penjelasan: tampilkan Pengeluaran Pajak → Setoran PPN sebagai kategori pengeluaran kas dan laporan terpisah, bukan tambahan Beban Pajak di P&L. Akun Tax Expense tetap untuk biaya pajak yang benar-benar dibebankan. Halaman PPN Admin 2 mempunyai riwayat kategori tersebut; Reports khusus Superadmin menyediakan Pengeluaran Pajak · Setoran PPN dengan periode dan Cetak/PDF.

### Ringkasan draft Bills dan PPN otomatis
PPN bills (Rp) read-only dan otomatis mengikuti opsi PO, dihitung ulang dari SKU/qty/harga aktual. PO lama tanpa opsi menyediakan pilihan A · P / B · NP pada draft bills, tanpa mengubah PO terotorisasi. Ringkasan A: Sub total barang, Diskon diterapkan, DPP nilai lain2, PPN 12%, Jumlah yang harus dibayar, Nota kredit tersedia, Potongan nota kredit, Harus dibayar setelah nota kredit. Ringkasan B sama tanpa DPP/PPN. Diskon PO sudah tercakup pada harga per pcs dan tidak dikurangkan dua kali; persentasenya dibawa dan disnapshot pada bills. Nilai nota kredit mengikuti supplier/tanggal dan baru dikonsumsi saat otorisasi/simpan.

### Laporan Komisi Sales
Reports dan endpoint laporan hanya Superadmin. Tombol Laporan Komisi menyediakan pilihan bulan kalender, ringkasan per sales dan rincian invoice, serta Cetak/PDF. Komisi 2% dihitung setelah invoice selesai dilunasi, di bulan tanggal pelunasan pertama; cicilan dikumpulkan sampai bulan tersebut. Dasar hanya uang customer untuk barang, tidak termasuk PPN, write off atau nota kredit. Bagian barang dari pembayaran dihitung proporsional terhadap nilai barang/tagihan pada pelunasan; komisi dibulatkan ke rupiah atas total dasar tiap sales per bulan. Akhir periode mengikuti hari kalender terakhir termasuk Februari. Sales disnapshot pada invoice baru; invoice lama mengikuti SO sumber. Laporan hanya membaca transaksi, tidak otomatis membukukan biaya atau membayar komisi.

### Pembayaran komisi oleh Superadmin
Tombol Bayar di setiap baris Laporan Komisi meminta tanggal, jumlah rupiah, bank aktif dan referensi unik. Pembayaran sebagian diperbolehkan; jumlah harus positif dan maksimal sisa komisi yang sudah diperoleh pada tanggal pembayaran. Server membatasi khusus Superadmin, memvalidasi ulang perhitungan dan seluruh pembayaran periode/sales untuk mencegah pembayaran ganda. Pembayaran disimpan sebagai check append-only dengan purpose sales-commission, periode dan sales; tidak memerlukan koleksi/migrasi baru. Transaksi dan jurnal atomik memakai mekanisme command/revisi/idempotensi yang sama: debit beban Komisi sales, kredit bank. Beban mengurangi laba pada tanggal pembayaran, bukan tanggal periode komisi. Laporan menampilkan sudah dibayar, sisa dan riwayat; jurnal lama tidak diubah.

### Skema komisi bulanan dan tiga bulanan
Tambahan konfirmasi: komisi terdiri dari 2% bulanan dan 1% tiga bulanan atas dasar pembayaran barang yang sama (tanpa PPN/write off/nota kredit), mengikuti tanggal pelunasan invoice. Periode tiga bulanan tetap: 1 Jan–31 Mar, 1 Apr–30 Jun, 1 Jul–30 Sep, 1 Okt–31 Des. Pemilihan akhir kuartal hanya Maret/Juni/September/Desember; pembayaran tersedia mulai tanggal terakhir kuartal dan sisa dapat dibayar setelahnya. Jenis komisi dipisahkan pada laporan, saldo, referensi periode dan check pembayaran; pembayaran bulanan tidak mengurangi hak tiga bulanan. Checks lama tanpa commissionFrequency tetap dibaca sebagai monthly, tanpa mengubah transaksi/jurnal lama atau migrasi data. Check baru menyimpan monthly/quarterly. Batas pembayaran dan hak akses divalidasi ulang di server; jurnal keduanya debit Komisi sales/kredit bank pada tanggal pembayaran. Kolom Tarif tetap tidak ditampilkan. Reports menyediakan contoh simulasi terpisah untuk keduanya.

### Dashboard Sales — tracking SO
Sales memiliki Dashboard Sales operasional dengan SO miliknya saja; halaman pertama login tetap SKU Center. Superadmin dapat memantau seluruh sales. Admin 1/2/3 tidak mendapat dashboard ini dan akses laporan keuangan sales tetap ditolak. Server membentuk projection whitelist: nomor SO/customer/sales, tahapan, waktu, nomor dokumen terkait serta qty kekurangan. Tidak mengirim supplier, harga beli, nilai bills, biaya atau margin.
Tahapan memakai bukti: SO tersimpan → draft PO kekurangan → PO disimpan/otorisasi Admin 1 → Print/PDF diklik → bills diotorisasi Admin 2 dan receipt stok masuk Lebak → invoice diotorisasi Admin 2/stok keluar Lebak, siap packing/kirim. Status PO Selesai saja tidak dijadikan bukti penerimaan atau pengiriman. PO tidak diperlukan jika seluruh stok telah dialokasikan. Respons supplier kosong tidak ditandai sebagai barang diterima. Print diklik bukan bukti supplier telah menerima dokumen; invoice bukan bukti barang diserahkan ke ekspedisi. Belum ada konfirmasi packing, resi atau serah terima terpisah.
Dashboard menyediakan pencarian SO/customer, ringkasan, rincian tahapan dan waktu. Pembaruan read-only tiap 30 detik saat aktif dan tidak membuka rincian/mengisi pencarian, atau manual. SO offline ditampilkan setelah berhasil sinkronisasi. Fitur ini turunan dokumen tersimpan, tidak memerlukan migrasi dan tidak membuat/mengubah stok, jurnal atau audit transaksi.

### Pengiriman Admin 3 dan tampilan tracking tabel
Dashboard Sales menggunakan tabel No / SO Number / Status. Lima istilah: Draft PO (menunggu Admin 1 atau cetak), Printed PO (otorisasi + Print/PDF PO), Proses Packing (bills diotorisasi/penerimaan Lebak atau stok tersedia tanpa pembelian), Printed Invoice (sesuai definisi user: invoice diotorisasi, stok Lebak keluar dan piutang tercatat; bukan event cetak baru), Sudah terkirim (Admin 3 mencatat tanggal pengiriman, ekspedisi, nomor resi). Rincian tahap tetap bisa dibuka pada status. Data pengiriman terlihat hanya untuk sales pemilik SO; Superadmin dapat memantau seluruhnya.
Admin 3 dan Superadmin memiliki halaman Pengiriman dengan pilihan SO yang sudah berinvoice diotorisasi dan gudang Lebak. Tidak membuka akses penuh Invoice untuk Admin 3. Tanggal kirim tidak boleh sebelum tanggal invoice atau melewati hari ini; ekspedisi/resi wajib maksimal 120 karakter. Satu konfirmasi append-only per SO, idempotensi/revisi/audit mengikuti command server. Tidak mengurangi stok atau memposting jurnal kedua kali. Migasi 9 menginisialisasi deliveryConfirmations tanpa mengubah transaksi lama.
SO Sudah terkirim disembunyikan dari Dashboard Sales mulai tanggal pengiriman + 7 hari kalender berdasarkan tanggal Jakarta. Contoh dikirim 1 Januari tampil sampai 7 Januari, disembunyikan mulai 8 Januari. Tanggal kirim yang dicatat mundur tetap memakai aturan tersebut. Tidak menghapus SO, invoice, pengiriman atau audit; dokumen tetap tersedia di menu Sales Order dan riwayat Pengiriman.

### SKU hanya dapat diedit admin
Menggantikan akses edit SKU untuk seluruh user: Doni/Lutfi/Dipa dan semua user berperan sales tidak memiliki product.edit. Tombol Edit SKU hilang karena mengikuti izin server. Server menolak perubahan metadata produk dan unggah/penggantian foto produk oleh sales; tambah/hapus SKU tetap ditolak. Sales tetap dapat melihat katalog/foto, Update SKU lokal, memilih barang dan membuat SO. Admin 1/2/3 dan Superadmin tetap dapat mengedit SKU dan foto sesuai validasi. Tidak mengubah produk, stok, jurnal atau akun user; perubahan izin ini tidak memerlukan migrasi.

### Kunci Edit/Hapus SO pada otorisasi Admin 1
Sales pemilik SO boleh Edit SO dan Hapus SO selama PO masih Draft/belum diotorisasi, termasuk draft yang sudah disimpan atau dikoreksi Admin 1. Edit SO menghitung ulang reservasi dan membangun kembali draft PO kekurangan yang perlu diperiksa ulang Admin 1; perubahan PO draft sebelumnya tetap tercatat di audit dan nomor PO tidak digunakan ulang. Begitu ada PO terkait diotorisasi Admin 1, kedua tindakan dikunci di server dan tombol menjadi disabled. Transaksi lanjutan seperti invoice/penerimaan juga tetap mengunci SO. State API mengirim canEditSo/canDeleteSo per SO; UI memakai hasil server, menyegarkan kunci setiap 30 detik tanpa mengganti isi form, dan revisi transaksi mencegah penyimpanan dari tab lama setelah otorisasi. Tidak memerlukan migrasi atau mengubah dokumen terotorisasi.

### Tambahkan pilihan SKU Center ke SO tersimpan
Sales memiliki tombol Tambahkan SKU ke SO di sebelah Buat Draft SO. Dropdown hanya SO miliknya dengan canEditSo=true (belum otorisasi PO/transaksi lanjutan). Checkbox, qty dan satuan dibawa ke tambahan; SKU yang sudah ada ditambah qty canonical pcs dan tidak diduplikasi. Pertahankan satuan lama jika total terbagi utuh, selain itu gunakan pcs agar tidak membulatkan barang. Harga SKU lama, customer, tempo, opsi invoice, diskon, tanggal dan catatan SO tetap; SKU baru memakai harga katalog server. Server so.append memeriksa kepemilikan, otorisasi, SKU/qty/satuan dan batas angka lagi dalam transaksi revisi/idempotensi; mengalokasikan ulang stok dan membangun ulang draft PO belum diotorisasi. Tidak mengeluarkan stok fisik atau membuat jurnal. Input harga/metadata lain dari client tidak dipercaya.
Setelah berhasil, buka SO yang diperbarui; pilihan dibersihkan hanya setelah penyimpanan. Katalog lokal juga mempunyai tombol tambahan dengan handoff pilihan ke ERP, membutuhkan internet/login untuk daftar dan validasi SO terbaru. Tidak menambahkan ke SO tersimpan secara offline dan tidak menghapus katalog lokal. Service worker shell v10 membawa tombol baru tanpa mengubah data katalog. Tidak memerlukan migrasi.

### Import / export SKU Excel dan CSV
SKU Center menyediakan Export Excel (.xlsx) dan Export CSV untuk user login. Export sales hanya kolom katalog (kode/nama/size/warna/harga jual/satuan/keterangan), tanpa harga beli atau stok; admin menerima harga beli dan stok_pcs juga. Template import dan Import Excel/CSV khusus Admin 1/2/3/Superadmin, mengikuti larangan edit SKU bagi sales.
Format import: header template pada baris pertama, maksimal 500 SKU dan 256 KB; CSV UTF-8 koma/titik koma mendukung kutipan dan teks multiline, Excel .xlsx asli dibaca dari sheet SKU atau sheet pertama. File .xls lama, formula/hyperlink, SKU duplikat dan input tidak valid ditolak. Arsip Excel diperiksa dan dibatasi ukuran setelah dekompresi sebelum dibaca. Export CSV melindungi sel yang dapat dianggap formula oleh Excel; export XLSX menyimpan teks sebagai teks.
Preview tidak mengubah data, menampilkan SKU baru/diperbarui/tetap, harga hasil, peringatan dan kesalahan per baris. Satu kesalahan menggagalkan seluruh penyimpanan. Commit product.import memeriksa role, revisi, hash pratinjau dan isi file lagi, memvalidasi semua baris, kemudian mengganti master secara atomik dengan audit/idempotensi normal. File diparsing sebelum transaksi SQLite; validasi master dan jurnal tetap dalam transaksi. SKU lama tidak dihapus saat tidak tercantum di file, createdAt/foto tetap. SKU baru mendapat createdAt dari server.
Stok/qty pada file bersifat informasi, tidak mengubah stok, reservasi, cost pool atau ledger. Harga beli/jual pada file adalah rupiah per pcs, terlepas dari satuan SKU. Harga jual input juga informasi: jika harga beli tetap gunakan harga jual lama; jika berubah gunakan rumus R yang sudah disepakati. Guard perubahan harga beli stok awal tetap berlaku. Import metadata tidak menerbitkan invoice/bills atau jurnal. Tidak memerlukan migrasi. ExcelJS dipasang sebagai dependency runtime dengan override dependensi perbaikan keamanan dan package-lock untuk instalasi Windows/lokal.
