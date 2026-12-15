# Bank-Dbest

Bank Digital, Bimbingan, Evaluasi & Simulasi Tes.

## Bank Soal SKB

Bank Soal SKB terpisah dari Bank Soal SKD, ada di `js/skb-bank.js`, per bidang:
Hukum, Kesehatan, Pendidikan, Administrasi/Pemerintahan, Teknologi Informasi,
dan Keuangan/Akuntansi. Jumlah soal saat ini **200 per bidang (total 1.200
soal)**, diperbarui 15 Desember 2026.

Status saat ini: **SKB masih Coming Soon untuk peserta.** Test SKB hanya bisa
diakses sebagai pratinjau Admin Dek M sesudah login admin (klik avatar Dek M di
Desk, login admin, lalu tombol "Test SKB (Pratinjau Admin)"). Jangan dibuka
untuk peserta sampai Bang Best mengizinkan.

Format tambah soal — tambahkan satu baris ke bidang yang sesuai di `js/skb-bank.js`:

```js
["Pertanyaan", "Jawaban benar", "Pengecoh 1", "Pengecoh 2", "Pengecoh 3", "Pengecoh 4", "Pembahasan"]
```

Posisi jawaban benar A–E diacak merata otomatis. Soal harus orisinal, jangan
menyalin soal berhak cipta. Sesudah menambah soal, unggah `js/skb-bank.js`
(naikkan versi `?v=` di `index.html` bila perlu agar cache peserta segar).
