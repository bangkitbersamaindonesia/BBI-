# Import / Export Customer Center

Hanya superadmin dapat menggunakan tombol atau API Import / Export Customer. Sales dan Admin 1–3 tetap memiliki akses form customer sesuai aturan yang sudah berlaku, tetapi tidak dapat mengunduh template, export, pratinjau import, atau menyimpan batch import.

Customer Center menyediakan Export Excel, Export CSV, dan Import Excel / CSV. Pop-up import menyediakan template kosong, pemilihan file, pratinjau baris baru/perubahan/tetap dan kesalahan. Semua kesalahan harus diperbaiki sebelum tombol Simpan dapat digunakan.

File CSV UTF-8 atau XLSX dibatasi 2 MB / 5.000 baris, dengan validasi arsip, tipe sel dan rumus yang sama dengan import SKU. Kolom template: nama_customer, sales, term_of_payment, nama_kontak, telepon, alamat_tagihan, alamat_kirim, alamat_ekspedisi, geografi, catatan, aktif.

Nama customer menjadi kunci pencocokan tanpa membedakan huruf besar/kecil. Nama tersimpan tidak diganti agar referensi transaksi tetap utuh. Customer baru wajib memiliki nama, sales aktif dan term valid (Cash, Net 14, Net 30, Net 45, Net 60, Net 75). Geografi jika diisi harus Jawa atau Luar Pulau. Aktif menerima true/false, 1/0, aktif/nonaktif. Untuk memperbarui sebagian field, cukup sertakan nama_customer dan kolom yang ingin diubah. Nilai kosong pada kolom yang disertakan akan mengosongkan field tersebut, kecuali field wajib tetap harus valid.

Import memakai validasi form customer yang sama, termasuk larangan memindahkan sales customer bertransaksi tanpa serah terima. Foto privat tetap dikelola melalui upload customer dan dipertahankan saat update. Piutang, invoice, pembayaran, stok dan jurnal tidak diimpor atau diubah.

Parsing file dilakukan sebelum transaksi database. Penyimpanan memvalidasi ulang seluruh batch, hash pratinjau dan revision, kemudian memakai transaksi atomik, idempotency dan audit ERP. Tidak ada perubahan skema database atau kebijakan akuntansi.
