# Bank-Dbest

Bank Digital, Bimbingan, Evaluasi & Simulasi Tes.

## Bank Soal SKB

Bank Soal SKB terpisah dari Bank Soal SKD, ada di `js/skb-bank.js`, per bidang:
Hukum, Kesehatan, Pendidikan, Administrasi/Pemerintahan, Teknologi Informasi,
Keuangan/Akuntansi, Kehutanan & Lingkungan, Keamanan & Intelijen, Imigrasi &
Pemasyarakatan, dan Statistik & Data. Jumlah soal saat ini **200 per bidang
(total 2.000 soal)**, diperbarui 21 Desember 2026.

Status saat ini: **Arena SKB resmi dibuka untuk peserta** sejak 21 Desember
2026 (10 bidang, 2.000 soal). Peserta masuk bila lulus tryout SKD di Bank Best
atau bukti nilai SKD BKN-nya disetujui Dek M.

Format tambah soal — tambahkan satu baris ke bidang yang sesuai di `js/skb-bank.js`:

```js
["Pertanyaan", "Jawaban benar", "Pengecoh 1", "Pengecoh 2", "Pengecoh 3", "Pengecoh 4", "Pembahasan"]
```

Posisi jawaban benar A–E diacak merata otomatis. Soal harus orisinal, jangan
menyalin soal berhak cipta. Sesudah menambah soal, unggah `js/skb-bank.js`
(naikkan versi `?v=` di `index.html` bila perlu agar cache peserta segar).
