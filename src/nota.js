// Membaca invoice "Faktur Penjualan" PT Nurindo Kharisma Arrahmah dari teks hasil OCR gambar.

/** "2,100,000" → 2100000. Dipakai untuk kolom Disc (format FP MMM). */
export function parseNumber(str) {
  const s = str.trim();
  return /^-?(\d{1,3}(,\d{3})+|\d+)(\.\d+)?$/.test(s) ? Number(s.replace(/,/g, "")) : null;
}

/**
 * Label status pembayaran yang kadang ditulis di invoice, mis. "LUNAS", "Belum Lunas", "L U N A S", atau
 * "LUNAS 19/11/2026". Kalau jatuh di area tabel, label itu bukan barang.
 */
const STAMP = /^[^A-Z]*((SUDAH|BELUM)[\s]*)?L[\s]*U[\s]*N[\s]*A[\s]*S(?![A-Z])[^A-Z]*$/i;
export const isStamp = (text) => STAMP.test(String(text ?? "").trim());
