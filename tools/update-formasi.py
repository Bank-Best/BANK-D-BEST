#!/usr/bin/env python3
"""Perbarui snapshot daftar formasi SSCASN dari API publik BKN.

Dijalankan oleh GitHub Actions (server-side, tidak kena CORS browser) atau
manual. Hanya memakai pustaka standar Python.

Prinsip gagal aman: bila API tidak bisa diakses, formatnya berubah, atau
pemetaan field tidak pasti, skrip keluar non-zero TANPA mengubah berkas apa
pun, sehingga snapshot lama yang sudah terverifikasi tetap tayang.

Rekap pelamar per instansi TIDAK disentuh skrip ini (sumbernya infografik
Instagram BKN, tidak ada API publik); angka itu tetap diperbarui manual.
"""

import argparse
import json
import re
import sys
import time
import urllib.error
import urllib.request
from collections import Counter
from datetime import datetime
from pathlib import Path
from zoneinfo import ZoneInfo

API_BASE = "https://api-rekrutmen.bkn.go.id/portal/api"
EVENT_NAME = "Seleksi CASN Nasional 2026"
USER_AGENT = "Bank-Dbest-Formasi-Updater/1.0 (+https://bank-best.github.io/BANK-D-BEST/)"
TIMEOUT = 60

REPO_ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT_PATH = REPO_ROOT / "formasi-sscasn.json"
FORMASI_HTML_PATH = REPO_ROOT / "formasi.html"

KOLOM = [
    "jabatan",
    "instansi",
    "lokasi",
    "jumlah",
    "group_pendidikan",
    "pendidikan",
    "jenis_formasi",
    "penghasilan_min",
    "penghasilan_max",
]

# Alias field API yang masuk akal per kolom snapshot. Nama persis field API
# BKN tidak terdokumentasi publik, jadi pemetaan dicari dari daftar ini dan
# divalidasi ketat; kolom wajib yang tidak ketemu = gagal aman.
ALIASES = {
    "jabatan": ["jabatan", "nama_jabatan", "namaJabatan", "jabatan_nama", "position"],
    "instansi": ["instansi", "nama_instansi", "namaInstansi", "instansi_nama", "agency"],
    "lokasi": [
        "lokasi",
        "lokasi_formasi",
        "lokasiFormasi",
        "nama_lokasi",
        "lokasi_nama",
        "penempatan",
        "unit_kerja",
        "nama_unit_kerja",
    ],
    "jumlah": ["jumlah", "kebutuhan", "jumlah_kebutuhan", "kuota", "jumlah_formasi"],
    "group_pendidikan": [
        "group_pendidikan",
        "grup_pendidikan",
        "kelompok_pendidikan",
        "jenjang_pendidikan",
        "groupPendidikan",
        "group_pendidikan_nama",
    ],
    "pendidikan": [
        "pendidikan",
        "kualifikasi_pendidikan",
        "kualifikasiPendidikan",
        "nama_pendidikan",
        "pendidikan_nama",
    ],
    "jenis_formasi": ["jenis_formasi", "jenisFormasi", "formasi_jenis", "nama_jenis_formasi"],
    "penghasilan_min": [
        "penghasilan_min",
        "penghasilanMin",
        "gaji_min",
        "gajiMin",
        "estimasi_gaji_min",
        "penghasilan_dari",
    ],
    "penghasilan_max": [
        "penghasilan_max",
        "penghasilanMax",
        "gaji_max",
        "gajiMax",
        "estimasi_gaji_max",
        "penghasilan_sampai",
    ],
}

BULAN = [
    "Januari", "Februari", "Maret", "April", "Mei", "Juni",
    "Juli", "Agustus", "September", "Oktober", "November", "Desember",
]


class GagalAman(Exception):
    """Kegagalan yang harus menghentikan skrip tanpa mengubah berkas."""


def fetch_json(url):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "application/json",
            "Origin": "https://sscasn.bkn.go.id",
            "Referer": "https://sscasn.bkn.go.id/daftar-formasi",
        },
    )
    body = None
    last_exc = None
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=TIMEOUT) as resp:
                body = resp.read()
            break
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            last_exc = exc
            if attempt < 2:
                time.sleep(5 * (attempt + 1))
    if body is None:
        raise GagalAman(f"gagal mengambil {url} sesudah 3 percobaan: {last_exc}")
    try:
        return json.loads(body.decode("utf-8"))
    except (UnicodeDecodeError, json.JSONDecodeError) as exc:
        raise GagalAman(f"respons {url} bukan JSON valid: {exc}") from exc


def extract_list(payload, konteks):
    """Ambil daftar baris dari payload list atau dict pembungkus umum."""
    if isinstance(payload, list):
        return payload
    if isinstance(payload, dict):
        for key in ("data", "content", "items", "result", "results", "list"):
            value = payload.get(key)
            if isinstance(value, list):
                # Tolak halaman parsial: bila payload mengaku totalnya lebih
                # besar dari baris yang dikirim, datanya tidak lengkap.
                for total_key in ("totalElements", "total", "total_data", "jumlah_data"):
                    total = payload.get(total_key)
                    if isinstance(total, int) and total > len(value):
                        raise GagalAman(
                            f"{konteks}: payload hanya memuat {len(value)} dari "
                            f"{total} baris (berhalaman); menolak data parsial"
                        )
                return value
            if isinstance(value, dict):
                return extract_list(value, konteks)
    raise GagalAman(f"{konteks}: bentuk payload tidak dikenal: {type(payload).__name__}")


def find_event_id(payload):
    events = extract_list(payload, "daftar event")
    cocok = []
    for event in events:
        if not isinstance(event, dict):
            continue
        strings = [str(v) for v in event.values() if isinstance(v, (str, int))]
        if any(EVENT_NAME.lower() in s.lower() for s in strings):
            cocok.append(event)
    if len(cocok) != 1:
        raise GagalAman(
            f"event '{EVENT_NAME}' ditemukan {len(cocok)} kali, harus tepat 1"
        )
    event = cocok[0]
    for key in ("id", "event_id", "id_event", "kode", "kode_event", "eventId"):
        if event.get(key) not in (None, ""):
            return event[key]
    raise GagalAman(f"event '{EVENT_NAME}' tidak punya field id yang dikenal: {sorted(event)}")


def flatten(value):
    """Ratakan nilai API: dict -> nama/labelnya, list -> gabung ' | '."""
    if isinstance(value, dict):
        for key in ("nama", "name", "label", "keterangan", "nilai"):
            if value.get(key) not in (None, ""):
                return flatten(value[key])
        return None
    if isinstance(value, list):
        parts = [flatten(v) for v in value]
        parts = [str(p) for p in parts if p not in (None, "")]
        return " | ".join(parts) if parts else None
    return value


def pick(row, kolom):
    for alias in ALIASES[kolom]:
        if alias in row:
            return flatten(row[alias]), alias
    return None, None


def to_int(value, kolom, idx):
    if value is None or value == "":
        return None
    if isinstance(value, bool):
        raise GagalAman(f"baris {idx} kolom {kolom}: boolean tidak valid")
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, str):
        cleaned = re.sub(r"[^0-9-]", "", value)
        if cleaned not in ("", "-"):
            return int(cleaned)
    raise GagalAman(f"baris {idx} kolom {kolom}: tidak bisa jadi angka: {value!r}")


def map_rows(api_rows):
    """Petakan baris API ke baris snapshot ter-decode (list 9 nilai)."""
    if not api_rows or not all(isinstance(r, dict) for r in api_rows):
        raise GagalAman("baris API kosong atau bukan objek JSON")
    # Pemetaan harus konsisten: alias yang dipakai ditentukan dari baris
    # pertama yang memuatnya, lalu wajib ada di mayoritas baris.
    used_alias = {}
    for kolom in KOLOM:
        for row in api_rows:
            _, alias = pick(row, kolom)
            if alias:
                used_alias[kolom] = alias
                break
    wajib = ["jabatan", "instansi", "lokasi", "jumlah", "jenis_formasi"]
    hilang = [k for k in wajib if k not in used_alias]
    if hilang:
        raise GagalAman(
            f"kolom wajib {hilang} tidak ketemu di field API; "
            f"field yang tersedia: {sorted(api_rows[0])}"
        )
    print("Pemetaan field API -> kolom snapshot:")
    for kolom in KOLOM:
        print(f"  {kolom}: {used_alias.get(kolom, '(tidak ada, diisi kosong/null)')}")

    rows = []
    for idx, api_row in enumerate(api_rows):
        row = []
        for kolom in KOLOM:
            value, _ = pick(api_row, kolom)
            if kolom in ("jumlah", "penghasilan_min", "penghasilan_max"):
                value = to_int(value, kolom, idx)
            else:
                # Normalisasi lama: group_pendidikan/pendidikan null -> ''.
                # Teks lain dipertahankan persis seperti API (termasuk spasi
                # tepi) agar perbandingan dengan snapshot lama tidak
                # menganggap beda spasi sebagai perubahan data.
                value = "" if value is None else str(value)
            row.append(value)
        rows.append(row)
    return rows


def validate(rows, old_rows):
    if not rows:
        raise GagalAman("tidak ada baris formasi dari API")
    total_kursi = 0
    for idx, row in enumerate(rows):
        jumlah = row[KOLOM.index("jumlah")]
        if not isinstance(jumlah, int) or jumlah <= 0:
            raise GagalAman(f"baris {idx}: jumlah kursi tidak valid: {jumlah!r}")
        total_kursi += jumlah
    if total_kursi <= 0:
        raise GagalAman("total kursi nol")
    # Kolom teks wajib tidak boleh kosong massal.
    for kolom in ("jabatan", "instansi", "lokasi", "jenis_formasi"):
        i = KOLOM.index(kolom)
        kosong = sum(1 for r in rows if not r[i])
        if kosong > len(rows) * 0.05:
            raise GagalAman(f"kolom {kolom} kosong di {kosong}/{len(rows)} baris")
    for kolom in ("group_pendidikan", "pendidikan"):
        i = KOLOM.index(kolom)
        kosong = sum(1 for r in rows if not r[i])
        if kosong > len(rows) * 0.20:
            raise GagalAman(f"kolom {kolom} kosong di {kosong}/{len(rows)} baris")
    for kolom in ("penghasilan_min", "penghasilan_max"):
        i = KOLOM.index(kolom)
        kosong = sum(1 for r in rows if r[i] is None)
        if kosong > len(rows) * 0.50:
            raise GagalAman(f"kolom {kolom} null di {kosong}/{len(rows)} baris")
    # Lindungi dari data parsial: penurunan drastis dari snapshot lama
    # hampir pasti berarti API berubah/terpotong, bukan formasi hilang.
    if old_rows:
        old_kursi = sum(r[KOLOM.index("jumlah")] for r in old_rows)
        if len(rows) < len(old_rows) * 0.5 or total_kursi < old_kursi * 0.5:
            raise GagalAman(
                f"data baru jauh lebih kecil dari snapshot lama "
                f"({len(rows)} vs {len(old_rows)} formasi, "
                f"{total_kursi} vs {old_kursi} kursi); menolak"
            )
    return total_kursi


def decode_snapshot(snapshot):
    kamus = snapshot["kamus"]
    return [[kamus[i][v] for i, v in enumerate(row)] for row in snapshot["data"]]


def encode_snapshot(rows, diambil):
    kamus = []
    data = [[] for _ in rows]
    for i in range(len(KOLOM)):
        index = {}
        daftar = []
        for r, row in enumerate(rows):
            value = row[i]
            # Kunci kamus harus membedakan None, '' dan angka/string.
            key = (type(value).__name__, value)
            if key not in index:
                index[key] = len(daftar)
                daftar.append(value)
            data[r].append(index[key])
        kamus.append(daftar)
    return {
        "sumber": "Daftar formasi resmi SSCASN BKN (api-rekrutmen.bkn.go.id/portal/api/spf)",
        "event": EVENT_NAME,
        "diambil": diambil,
        "total_formasi": len(rows),
        "total_kursi": sum(r[KOLOM.index("jumlah")] for r in rows),
        "kolom": KOLOM,
        "kamus": kamus,
        "data": data,
    }


def format_diambil(now=None):
    now = now or datetime.now(ZoneInfo("Asia/Jakarta"))
    return (
        f"{now.day} {BULAN[now.month - 1]} {now.year} "
        f"pukul {now.hour:02d}.{now.minute:02d} WIB"
    )


def update_html_date(diambil):
    """Perbarui hanya tanggal snapshot hardcoded di formasi.html."""
    if not FORMASI_HTML_PATH.exists():
        return False
    html = FORMASI_HTML_PATH.read_text(encoding="utf-8")
    pattern = re.compile(
        r"(Snapshot daftar formasi resmi diambil <b>)[^<]+(</b>)"
    )
    new_html, count = pattern.subn(rf"\g<1>{diambil}\g<2>", html, count=1)
    if count and new_html != html:
        FORMASI_HTML_PATH.write_text(new_html, encoding="utf-8")
        return True
    return False


def rows_equal(a, b):
    """Bandingkan isi ter-decode sebagai multiset (urutan API boleh beda)."""
    return Counter(tuple(r) for r in a) == Counter(tuple(r) for r in b)


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="ambil dan validasi data, laporkan hasil, jangan tulis berkas",
    )
    args = parser.parse_args(argv)

    old_snapshot = None
    old_rows = []
    if SNAPSHOT_PATH.exists():
        old_snapshot = json.loads(SNAPSHOT_PATH.read_text(encoding="utf-8"))
        old_rows = decode_snapshot(old_snapshot)

    event_payload = fetch_json(f"{API_BASE}/event")
    event_id = find_event_id(event_payload)
    print(f"Event '{EVENT_NAME}' id={event_id}")
    spf_payload = fetch_json(f"{API_BASE}/spf/{event_id}")
    api_rows = extract_list(spf_payload, "daftar formasi (spf)")
    rows = map_rows(api_rows)
    total_kursi = validate(rows, old_rows)
    print(f"Data API valid: {len(rows)} formasi, {total_kursi} kursi")

    if old_rows and rows_equal(rows, old_rows):
        print("Isi sama dengan snapshot lama; tidak ada berkas diubah.")
        return 0

    diambil = format_diambil()
    if args.dry_run:
        print(
            f"[dry-run] Isi BERBEDA dari snapshot lama "
            f"({len(old_rows)} formasi lama). Berkas tidak ditulis. "
            f"Snapshot baru akan bertanggal {diambil}."
        )
        return 0

    snapshot = encode_snapshot(rows, diambil)
    # Tulis atomik lewat berkas sementara di folder yang sama.
    tmp_path = SNAPSHOT_PATH.with_suffix(".json.tmp")
    tmp_path.write_text(
        json.dumps(snapshot, ensure_ascii=False, separators=(",", ":")),
        encoding="utf-8",
    )
    tmp_path.replace(SNAPSHOT_PATH)
    print(f"Snapshot baru ditulis: {len(rows)} formasi, {total_kursi} kursi, {diambil}")
    if update_html_date(diambil):
        print("Tanggal snapshot di formasi.html diperbarui.")
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except GagalAman as exc:
        print(f"GAGAL AMAN, berkas tidak diubah: {exc}", file=sys.stderr)
        sys.exit(1)
