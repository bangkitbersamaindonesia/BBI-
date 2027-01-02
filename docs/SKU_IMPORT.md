# SKU Center: import CSV / Excel

Admin 1, Admin 2, Admin 3 dan Superadmin dapat menambah atau mengubah master SKU melalui pratinjau import. Sales hanya dapat export katalog tanpa harga beli, stok atau referensi akun internal.

Form dan export admin mencakup Active Status, Type, Account (pendapatan), COGS Account, Asset Account, Purchase Description, Preferred Vendor, Reorder Pt (Min), MPN. Semua referensi akun merupakan metadata: pengisian tidak mengubah jurnal atau kebijakan pajak. Stok tetap melalui proses persediaan yang diotorisasi.

Batas file 2 MB / 5.000 baris. Format CSV UTF-8 atau XLSX, maksimum 40 kolom. CSV QuickBooks 19 kolom dengan pecahan desimal koma yang tidak dikutip dapat dibaca melalui pengenalan schema sumber; schema lain tetap memakai parser CSV biasa. Hanya Inventory Part ditambahkan sebagai SKU; item layanan, diskon dan pajak ditampilkan sebagai daftar yang dilewati.

Untuk file QuickBooks, admin wajib menentukan apakah Cost adalah harga per U/M atau per pcs. Bila per U/M, harga dibagi jumlah pcs dan dibulatkan ke rupiah terdekat menggunakan aritmetika integer. Tentukan isi pcs secara terpisah untuk Pak (Pak) dan Pak (0.5); sistem tidak menebak. Pak diubah menjadi unit pcs setelah konversi, bukan ditambahkan sebagai unit transaksi baru. Satuan sumber kosong dianggap pcs dan disebutkan dalam peringatan pratinjau. Size/warna yang tidak tersedia diberi penanda “Belum diisi” untuk dilengkapi. Harga jual tetap mengikuti aturan R ERP; Price sumber tidak menimpa aturan ini.

Quantity On Hand tidak diimpor ke saldo. Import master tidak menambah stok, saldo awal, atau jurnal. Referensi akun yang tidak sesuai CoA perlu ditinjau; import tidak otomatis membuat akun.

Semua baris harus valid sebelum disimpan. Penyimpanan memakai revision check, fingerprint pratinjau, idempotency, transaksi atomik dan audit yang sama dengan perintah ERP lainnya. File asli pengguna tidak dimasukkan ke repository atau otomatis diimpor ke database aktif.

Sales Tax Code, Accumulated Depreciation dan Tax Agency tidak lagi menjadi field SKU. Migrasi 10 menghapus metadata lama secara atomik dan mencatat audit; histori audit dan jurnal tidak dihapus. Import file QuickBooks lama masih dapat dibaca tetapi ketiga kolom tersebut diabaikan. File QuickBooks yang telah dikurangi menjadi 16 kolom juga didukung.
