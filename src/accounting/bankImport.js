// =====================================================================
//  IMPOR MUTASI BANK (CSV / teks tempel dari Excel)
//  Kolom dikenali dari judul: Tanggal, Keterangan, Debet/Keluar, Kredit/Masuk, atau satu kolom Jumlah/Mutasi
//  (minus atau akhiran DB/DR = keluar, CR = masuk), dan Saldo (opsional).
// =====================================================================
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, mei: 5, may: 5, jun: 6, jul: 7, agu: 8, agt: 8, aug: 8, sep: 9, okt: 10, oct: 10, nov: 11, des: 12, dec: 12 };
const pad = (n) => String(n).padStart(2, "0");

export function splitRows(text) {
  const src = String(text || "").replace(/^\uFEFF/, "");
  const first = src.split(/\r?\n/).filter((l) => l.trim()).slice(0, 8).join("\n");
  const count = (ch) => (first.match(new RegExp(ch === "\t" ? "\\t" : "\\" + ch, "g")) || []).length;
  const delim = [["\t", count("\t")], [";", count(";")], [",", count(",")]].sort((a, b) => b[1] - a[1])[0];
  const d = delim[1] > 0 ? delim[0] : ",";
  const rows = []; let row = [], cur = "", q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"') { if (src[i + 1] === '"') { cur += '"'; i++; } else q = false; } else cur += c; }
    else if (c === '"') q = true;
    else if (c === d) { row.push(cur); cur = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && src[i + 1] === "\n") i++; row.push(cur); cur = ""; if (row.some((x) => x.trim())) rows.push(row); row = []; }
    else cur += c;
  }
  row.push(cur); if (row.some((x) => x.trim())) rows.push(row);
  return rows.map((r) => r.map((x) => x.trim()));
}

export function parseDate(v) {
  let s = String(v || "").trim().replace(/[T ]\d{1,2}:\d{2}(:\d{2})?.*$/, "");
  let m;
  if ((m = s.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/))) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  if ((m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})$/))) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${pad(m[2])}-${pad(m[1])}`; }
  if ((m = s.match(/^(\d{1,2})[ -]([A-Za-z]{3})[A-Za-z]*[ -,]*(\d{2,4})$/))) { const mo = MONTHS[m[2].toLowerCase()]; if (mo) { const y = m[3].length === 2 ? "20" + m[3] : m[3]; return `${y}-${pad(mo)}-${pad(m[1])}`; } }
  return "";
}

// -> { value, sign } ; sign: "DB" | "CR" | "" (dari akhiran/awalan teks)
export function parseAmount(v) {
  let s = String(v ?? "").trim();
  if (!s) return null;
  let sign = "";
  const mk = s.match(/\b(DB|DR|D|CR|K)\.?\s*$/i) || s.match(/^(DB|DR|CR)\b/i);
  if (mk) { sign = /^(DB|DR|D)$/i.test(mk[1]) ? "DB" : "CR"; s = s.replace(mk[0], ""); }
  let neg = false;
  if (/^\(.*\)$/.test(s.trim())) { neg = true; s = s.trim().slice(1, -1); }
  s = s.replace(/rp\.?/i, "").replace(/\s/g, "");
  if (s.startsWith("-")) { neg = true; s = s.slice(1); }
  if (s.startsWith("+")) s = s.slice(1);
  if (!/^[\d.,]+$/.test(s) || !/\d/.test(s)) return null;
  const hasDot = s.includes("."), hasCom = s.includes(",");
  if (hasDot && hasCom) { const dec = s.lastIndexOf(".") > s.lastIndexOf(",") ? "." : ","; const th = dec === "." ? "," : "."; s = s.split(th).join("").replace(dec, "."); }
  else if (hasCom) s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.split(",").join("") : s.replace(",", ".");
  else if (hasDot) s = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.split(".").join("") : s;
  const n = Number(s);
  if (!Number.isFinite(n)) return null;
  return { value: neg ? -n : n, sign };
}

const hasAny = (h, words) => words.some((w) => h.includes(w));
export function detectColumns(header) {
  const h = header.map((x) => x.toLowerCase());
  const find = (pred) => h.findIndex(pred);
  const date = find((x) => hasAny(x, ["tanggal", "tgl", "date", "posting"]));
  const bal = find((x) => hasAny(x, ["saldo", "balance"]));
  const debit = find((x) => hasAny(x, ["debet", "debit", "keluar", "withdraw", "pengeluaran"]) && !hasAny(x, ["saldo"]));
  const credit = find((x) => hasAny(x, ["kredit", "credit", "masuk", "deposit", "pemasukan"]) && !hasAny(x, ["saldo"]));
  const amount = find((x, i) => i !== bal && i !== debit && i !== credit && hasAny(x, ["jumlah", "amount", "nominal", "mutasi"]));
  const desc = find((x, i) => i !== date && hasAny(x, ["keterangan", "uraian", "deskripsi", "description", "remark", "berita", "transaksi", "detail"]));
  return { date, desc, debit, credit, amount, bal };
}

export function parseBankText(text) {
  const rows = splitRows(text);
  const warnings = [];
  let hi = rows.findIndex((r) => { const c = detectColumns(r); return c.date >= 0 && (c.debit >= 0 || c.credit >= 0 || c.amount >= 0); });
  if (hi < 0) return { lines: [], warnings: ["Baris judul kolom tidak ditemukan. Pastikan ada kolom Tanggal dan Debet/Kredit (atau Jumlah)."], error: true };
  const col = detectColumns(rows[hi]);
  const lines = []; let skipped = 0;
  rows.slice(hi + 1).forEach((r) => {
    const date = parseDate(r[col.date]);
    if (!date) { skipped++; return; }
    let inn = 0, out = 0;
    if (col.debit >= 0 || col.credit >= 0) {
      const d = col.debit >= 0 ? parseAmount(r[col.debit]) : null, c = col.credit >= 0 ? parseAmount(r[col.credit]) : null;
      out = Math.abs(d?.value || 0); inn = Math.abs(c?.value || 0);
    } else {
      const a = parseAmount(r[col.amount]);
      if (!a) { skipped++; return; }
      const isOut = a.sign === "DB" || (a.sign === "" && a.value < 0);
      if (isOut) out = Math.abs(a.value); else inn = Math.abs(a.value);
    }
    if (inn < 0.005 && out < 0.005) { skipped++; return; }
    const bal = col.bal >= 0 ? parseAmount(r[col.bal]) : null;
    lines.push({ date, desc: col.desc >= 0 ? (r[col.desc] || "") : "", in: inn, out, bal: bal ? bal.value : null });
  });
  if (skipped) warnings.push(`${skipped} baris dilewati (bukan transaksi atau tanggal/jumlah tidak terbaca).`);
  if (!lines.length) warnings.push("Tidak ada transaksi yang terbaca.");
  if (col.desc < 0) warnings.push("Kolom keterangan tidak dikenali; keterangan dikosongkan.");
  return { lines, warnings, error: !lines.length, columns: col };
}

// ID stabil per baris supaya impor ulang (periode tumpang tindih) tidak menggandakan transaksi
export function withLineIds(lines) {
  const seen = {};
  return lines.map((l) => {
    const base = `${l.date}|${Math.round(l.in * 100)}|${Math.round(l.out * 100)}|${l.desc.toLowerCase().replace(/\s+/g, " ").slice(0, 60)}`;
    seen[base] = (seen[base] || 0) + 1;
    let h = 0; const s = `${base}#${seen[base]}`;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return { ...l, id: `${l.date.replace(/-/g, "")}-${h.toString(36)}` };
  });
}

const absDays = (a, b) => Math.abs((new Date(a + "T00:00:00Z") - new Date(b + "T00:00:00Z")) / 86400000);

// Cocokkan baris mutasi bank dengan baris pembukuan (jumlah sama, arah sama, tanggal terdekat dalam jendela hari).
// pairs: { [idBaris Bank]: kunciBaris Buku } = pasangan manual yang didahulukan.
export function matchBank(bankLines, bookRows, pairs = {}, windowDays = 7) {
  const matched = {}; // bankId -> bookKey
  const usedBook = new Set();
  const bookByKey = Object.fromEntries(bookRows.map((r) => [r.key, r]));
  Object.entries(pairs).forEach(([bid, key]) => { if (bookByKey[key] && !usedBook.has(key) && bankLines.some((b) => b.id === bid)) { matched[bid] = key; usedBook.add(key); } });
  bankLines.forEach((b) => {
    if (matched[b.id]) return;
    let best = null;
    bookRows.forEach((r) => {
      if (usedBook.has(r.key) || r.opening) return;
      const same = b.in > 0 ? Math.abs(r.debit - b.in) < 0.5 : Math.abs(r.credit - b.out) < 0.5;
      if (!same) return;
      const d = absDays(b.date, r.date);
      if (d > windowDays) return;
      if (!best || d < best.d) best = { key: r.key, d };
    });
    if (best) { matched[b.id] = best.key; usedBook.add(best.key); }
  });
  return { matched, usedBook };
}
