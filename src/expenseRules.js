// =====================================================================
//  ATURAN BEBAN UNTUK LAPORAN LABA RUGI
//  - Sewa dibayar di muka: dibebankan 1/12 per bulan selama 12 bulan sejak bulan bayar,
//    dihitung proporsional per hari untuk periode laporan.
//  - Pemusnahan stok: beban sebesar qty x harga modal batch pada tanggal berita acara.
// =====================================================================
export const PREPAID_CATEGORY = "Sewa Dibayar di Muka (Prepaid 1 Tahun)";
export const PREPAID_MONTHS = 12;

const pad = (n) => String(n).padStart(2, "0");
const iso = (y, m, d) => `${y}-${pad(m + 1)}-${pad(d)}`; // m = 0..11
const daysIn = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();

// Beban amortisasi pembayaran prepaid (amount, date) yang jatuh di periode [start, end] ('YYYY-MM-DD').
export function prepaidExpenseInRange(amount, date, start, end) {
  const [y0, m0] = String(date || "").split("-").map(Number);
  const total = Number(amount) || 0;
  if (!y0 || !m0 || !(total > 0)) return 0;
  const monthly = total / PREPAID_MONTHS;
  let sum = 0;
  for (let k = 0; k < PREPAID_MONTHS; k++) {
    const idx = (m0 - 1) + k;
    const y = y0 + Math.floor(idx / 12), m = idx % 12, dim = daysIn(y, m);
    const from = iso(y, m, 1) > start ? iso(y, m, 1) : start;
    const to = iso(y, m, dim) < end ? iso(y, m, dim) : end;
    if (from > to) continue;
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86400000) + 1;
    sum += monthly * (days / dim);
  }
  return sum;
}

export const disposalValue = (d) => (d?.items || []).reduce((s, it) => s + (Number(it.qty) || 0) * (Number(it.costPrice) || 0), 0);
