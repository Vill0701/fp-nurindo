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

/**
 * Angka rupiah di invoice: titik pemisah ribuan, tanpa desimal ("Rp 1.044.000"). "Rp" dan tanda lain di awal/akhir
 * dibuang. Angka yang kelompok ribuannya tidak lengkap ("1.04.000") tidak ditebak: hasilnya null.
 */
export function parseRupiah(text) {
  const s = String(text ?? "").replace(/^[^\d]*/, "").replace(/[^\d]*$/, "").replace(/\s/g, "");
  if (!/^(\d{1,3}(\.\d{3})+|\d+)$/.test(s)) return null;
  return Number(s.replace(/\./g, ""));
}

/** Tanggal dd/mm/yyyy di mana saja di teks → "yyyy-mm-dd"; null kalau tidak ada atau tidak valid. */
export function parseTanggal(text) {
  const m = /(\d{1,2})\s*[/\-.]\s*(\d{1,2})\s*[/\-.]\s*(\d{4})/.exec(String(text ?? ""));
  if (!m) return null;
  const [d, mo, y] = [Number(m[1]), Number(m[2]), Number(m[3])];
  const date = new Date(Date.UTC(y, mo - 1, d));
  if (date.getUTCMonth() !== mo - 1 || date.getUTCDate() !== d) return null;
  return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/**
 * Nama barang hasil OCR: huruf besar; salah baca yang sering muncul dibetulkan ("¥"/"×" → X, "{"/"}" → kurung,
 * "°" dan tanda kutip miring → ", "!" → I); garis tabel dan spasi ganda dibuang.
 */
export const cleanName = (text) =>
  String(text ?? "")
    .toUpperCase()
    .replace(/[¥×]/g, "X")
    .replace(/\{/g, "(")
    .replace(/\}/g, ")")
    .replace(/\(\(+/g, "(")
    .replace(/\)\)+/g, ")")
    .replace(/[°”“″]/g, '"')
    .replace(/!/g, "I")
    .replace(/[|]/g, " ")
    .replace(/\s+/g, " ")
    .trim();

const LABEL_GAP = /\s{2,}|\b[NM]o\.?\s*Faktur|\bT[gaq]l\.?\s*Faktur/i;
const afterLabel = (line, label) => line.replace(label, "").split(LABEL_GAP)[0].replace(/^[\s:|]+/, "").trim();

/**
 * Kop invoice dari baris-baris teks OCR: nama pelanggan (baris "Pelang"), alamat (baris "Alamat" dan lanjutannya),
 * No Faktur (5–8 angka), Tgl Faktur.
 */
export function parseHeader(lines) {
  const text = lines.map((l) => String(l ?? ""));
  const buyerLabel = /^\W*Pe[l1I]an[gq]{1,2}(an)?\b\.?\s*:?/i;
  const addressLabel = /^\W*A[l1I]amat\b\.?\s*:?/i;
  const buyerIndex = text.findIndex((l) => buyerLabel.test(l));
  const addressIndex = text.findIndex((l) => addressLabel.test(l));
  const buyerName = buyerIndex >= 0 ? afterLabel(text[buyerIndex], buyerLabel).replace(/!/g, "I") : "";
  const address = [];
  if (addressIndex >= 0) {
    address.push(afterLabel(text[addressIndex], addressLabel));
    for (const l of text.slice(addressIndex + 1)) {
      if (/^\W*INVOICE\b/i.test(l) || !l.trim()) break;
      address.push(l.split(LABEL_GAP)[0].trim());
    }
  }
  const all = text.join("\n");
  const number = (/[NM]o\.?\s*Faktur\s*[:;]?\s*(\d{5,8})\b/i.exec(all) ?? /(?:^|\s)(\d{8})(?:\s|$)/.exec(all))?.[1] ?? "";
  return { buyerName, address: address.filter(Boolean).join(" "), number, date: parseTanggal(all.match(/T[gaq]l\.?\s*Faktur.*$/im)?.[0] ?? all) };
}

const id = (n) => n.toLocaleString("id-ID");

/**
 * Susun invoice (bentuk sama dengan invoice FP MMM, dibaca computeFaktur) dari teks hasil OCR per sel.
 * rows: [{ no, name, qty, price, total, box? }] berupa teks; summary: { subTotal, dpp, ppn, total } berupa teks.
 * Baris yang sama sekali kosong dibuang. `marks` (kotak bagian yang dibaca) diteruskan apa adanya.
 */
export function buildInvoice({ header, rows, summary, marks = [] }) {
  const errors = []; // angka ringkasan yang tidak cocok satu sama lain: faktur ditahan
  const lines = [];
  const allMarks = [...marks];
  for (const r of rows) {
    const name = cleanName(r.name);
    const values = { qty: parseRupiah(r.qty), price: parseRupiah(r.price), total: parseRupiah(r.total) };
    const no = Number.parseInt(String(r.no ?? "").replace(/\D/g, ""), 10);
    if (!name && Object.values(values).every((v) => v == null) && !Number.isFinite(no)) continue;
    lines.push(withIssues({ no: Number.isFinite(no) ? no : lines.length + 1, code: "", name, ...values, unit: "PCS", disc: "" }));
    if (r.box) allMarks.push({ kind: "line", label: String(lines.length), ...r.box }); // nomor tanda = urutan baris
  }
  const s = Object.fromEntries(["subTotal", "dpp", "ppn", "total"].map((k) => [k, parseRupiah(summary?.[k])]));
  errors.push(...summaryErrors(s));
  return {
    number: header.number ?? "",
    date: header.date ?? null,
    buyerName: header.buyerName ?? "",
    address: header.address ?? "",
    pages: [{ index: 1, of: 1 }],
    lines,
    summary: { subTotal: s.subTotal ?? 0, discount: 0, ppn: s.ppn ?? 0, shipping: 0, total: s.total ?? 0, dpp: s.dpp ?? 0 },
    warnings: [],
    errors,
    notes: [],
    marks: allMarks,
  };
}

/** Angka ringkasan yang tidak cocok satu sama lain (null = tidak terbaca). */
function summaryErrors(s) {
  if (s.subTotal == null || s.ppn == null || s.total == null) return ["Sub Total, PPN, atau Grand Total tidak terbaca"];
  const errors = [];
  if (s.subTotal !== s.total) errors.push(`Sub Total (${id(s.subTotal)}) tidak sama dengan Grand Total (${id(s.total)})`);
  if (s.dpp !== s.subTotal - s.ppn) errors.push(`DPP di invoice (${s.dpp == null ? "tidak terbaca" : id(s.dpp)}) tidak sama dengan Sub Total − PPN (${id(s.subTotal - s.ppn)})`);
  return errors;
}

/**
 * Kemungkinan angka yang salah baca kalau Qty × Harga ≠ Jumlah: Harga = Jumlah ÷ Qty, Jumlah = Qty × Harga,
 * Qty = Jumlah ÷ Harga (pembagian hanya kalau hasilnya bilangan bulat). Hanya saran; dipakai lewat pilihan pengguna.
 */
export function suggestFixes({ qty, price, total }) {
  if (![qty, price, total].every((v) => typeof v === "number" && Number.isFinite(v)) || qty * price === total) return [];
  const whole = (v) => Number.isInteger(v) && v > 0;
  const out = [];
  if (qty > 0 && whole(total / qty)) out.push({ field: "price", value: total / qty });
  if (qty * price > 0) out.push({ field: "total", value: qty * price });
  if (price > 0 && whole(total / price)) out.push({ field: "qty", value: total / price });
  const now = { qty, price, total };
  return out.filter((s) => s.value !== now[s.field]);
}

/**
 * Isian dibetulkan baru setelah saran `field = value` dipakai di baris ke-`pos` (mulai 1). Baris asli disimpan di
 * `edits.lines` (hanya yang berbeda dari hasil baca, isian lain di baris itu tetap); baris tambahan di `edits.added`.
 */
export function withSuggestion(invoice, edits, pos, field, value) {
  const next = { lines: {}, added: [], summary: {}, header: [], ...edits };
  const extra = pos - invoice.lines.length - 1;
  if (extra >= 0) {
    next.added = (next.added ?? []).map((a, j) => (j === extra ? { ...a, [field]: value } : a));
    return next;
  }
  next.lines = { ...next.lines };
  const change = { ...next.lines[pos], [field]: value };
  if (value === invoice.lines[pos - 1]?.[field]) delete change[field];
  if (Object.keys(change).length) next.lines[pos] = change;
  else delete next.lines[pos];
  return next;
}

/** Baris faktur dengan urutan kunci tetap dan catatan masalahnya dihitung ulang. */
function withIssues(l) {
  const issues = [];
  if (l.qty == null || l.price == null || l.total == null) issues.push("Qty, Harga, atau Jumlah tidak terbaca");
  else if (l.qty * l.price !== l.total) issues.push(`Qty × Harga (${id(l.qty * l.price)}) tidak sama dengan Jumlah (${id(l.total)})`);
  if (!l.name) issues.push("Nama Barang kosong");
  else if (isStamp(l.name)) issues.push("nama barangnya label, bukan barang");
  const out = { no: l.no, code: l.code, name: l.name, qty: l.qty, unit: l.unit, price: l.price, disc: l.disc, total: l.total, issues };
  if (l.added) out.added = true;
  if (l.edited) out.edited = true;
  return out;
}

/**
 * Terapkan isian yang dibetulkan pengguna. edits = { number?, date?, buyerName?, lines?: { [pos]: {...} },
 * added?: [{ name, qty, price, total }], summary?: {...} }; pos mulai 1. Invoice asli tidak diubah.
 */
export function applyEdits(invoice, edits = {}) {
  const lines = invoice.lines.map((l, i) => {
    const change = edits.lines?.[i + 1];
    return change ? withIssues({ ...l, ...change, ...(change.name != null ? { name: cleanName(change.name) } : {}), edited: true }) : l;
  });
  for (const a of edits.added ?? []) {
    lines.push(withIssues({ no: lines.length + 1, code: "", name: cleanName(a.name), qty: a.qty ?? null, unit: "PCS", price: a.price ?? null, disc: "", total: a.total ?? null, added: true }));
  }
  const header = Object.fromEntries(["number", "date", "buyerName"].filter((k) => edits[k] != null).map((k) => [k, edits[k]]));
  if (!edits.summary) return { ...invoice, ...header, lines };
  // Ringkasan yang dibetulkan dicek ulang; angka 0 dari buildInvoice berarti tidak terbaca kalau belum dibetulkan
  const summary = { ...invoice.summary, ...edits.summary };
  const unreadKeys = (invoice.errors ?? []).some((e) => e.includes("tidak terbaca")) ? ["subTotal", "ppn", "total", "dpp"] : [];
  const s = Object.fromEntries(["subTotal", "dpp", "ppn", "total"].map((k) => [k, k in edits.summary ? edits.summary[k] : unreadKeys.includes(k) && !summary[k] ? null : summary[k]]));
  return { ...invoice, ...header, lines, summary, errors: summaryErrors(s) };
}

/** Invoice dengan No Faktur sama (gambar yang dikirim dua kali): yang pertama dipakai. */
export function dedupeByNumber(invoices) {
  const seen = new Set();
  const kept = [];
  const duplicates = [];
  for (const inv of invoices) {
    if (inv.number && seen.has(inv.number)) duplicates.push(inv);
    else {
      seen.add(inv.number);
      kept.push(inv);
    }
  }
  return { kept, duplicates };
}

/**
 * No Faktur dan Tgl Faktur dari dua pembacaan: `own` dari pengenal angka (number 8 angka, date 8 angka ddmmyyyy)
 * dan `tess` dari Tesseract (parseHeader). Pengenal angka lebih dipercaya; kalau Tesseract membaca lain, diberi
 * peringatan supaya dicocokkan dengan gambar.
 */
export function chooseHeader(own, tess) {
  const warnings = [];
  const ownNumber = /^\d{8}$/.test(own.number ?? "") ? own.number : "";
  const d = own.date ?? "";
  const ownDate = /^\d{8}$/.test(d) ? parseTanggal(`${d.slice(0, 2)}/${d.slice(2, 4)}/${d.slice(4)}`) : null;
  // Beda 1–2 angka: biasanya Tesseract tertukar 9/3; beda lebih banyak: pembacaan sendiri ikut membaca label
  const differ = (a, b) => [...a].filter((ch, i) => ch !== b[i]).length + Math.abs(a.length - b.length);
  const trustOwn = ownNumber && (!tess.number || differ(ownNumber, tess.number) <= 2);
  const number = (trustOwn ? ownNumber : tess.number || ownNumber) || "";
  const other = number === ownNumber ? tess.number : ownNumber;
  const date = ownDate ?? tess.date ?? null;
  if (!number) warnings.push("No Faktur tidak terbaca");
  else if (other && other !== number) warnings.push(`No Faktur terbaca ${number} (pembacaan lain: ${other}), cocokkan dengan gambar`);
  if (!date) warnings.push("Tgl Faktur tidak terbaca");
  else if (ownDate && tess.date && tess.date !== ownDate) warnings.push(`Tgl Faktur terbaca ${ownDate.split("-").reverse().join("/")} (pembacaan lain: ${tess.date.split("-").reverse().join("/")}), cocokkan dengan gambar`);
  return { number, date, warnings };
}
