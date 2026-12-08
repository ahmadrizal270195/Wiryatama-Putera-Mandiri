// =====================================================================
//  DAFTAR TAGIHAN UNTUK SALES
//  Jatuh tempo = tanggal faktur + 1 bulan kalender.
//  Kategori: "pribadi" = tipe pelanggan Individu/Dokter Pribadi (dan bukan pemungut pajak),
//  selain itu "instansi" (Apotek, Rumah Sakit, Klinik, Distributor, instansi pemerintah/BUMN).
// =====================================================================
export const TERM_MONTHS = 1;
export const PERSONAL_TYPE = "Individu/Dokter Pribadi";

export const CATEGORIES = [
  { id: "instansi", label: "Instansi" },
  { id: "pribadi", label: "Pribadi" },
  { id: "unknown", label: "Belum Ada Kategori" },
];

// 'YYYY-MM-DD' + n bulan. Tanggal 31 Jan + 1 bulan = akhir Februari (bukan lompat ke Maret).
export function dueDateOf(dateStr, months = TERM_MONTHS) {
  const [y, m, d] = String(dateStr || "").slice(0, 10).split("-").map(Number);
  if (!y || !m || !d) return "";
  const first = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, lastDay));
  return first.toISOString().slice(0, 10);
}

// Selisih hari: positif = sudah lewat jatuh tempo
export function daysLate(due, today) {
  if (!due || !today) return 0;
  return Math.round((Date.parse(today) - Date.parse(due)) / 86400000);
}

export function categoryOf(customer) {
  if (customer?.taxCollector) return "instansi";
  if (!customer?.type) return "unknown";
  return customer.type === PERSONAL_TYPE ? "pribadi" : "instansi";
}

// Faktur belum lunas dengan jatuh tempo <= dueUntil (kosong = semua), dikelompokkan
// per kategori lalu per pelanggan. Faktur tanpa tanggal selalu ikut supaya tidak hilang diam-diam.
export function buildCollectionList({ invoices, sos, customers, sisaOf, today, dueUntil }) {
  const soById = new Map((sos || []).map((s) => [s.id, s]));
  const custById = new Map((customers || []).map((c) => [c.id, c]));
  const rows = [];
  (invoices || []).forEach((inv) => {
    const sisa = Math.round(sisaOf(inv));
    if (!(sisa > 0)) return;
    const due = dueDateOf(inv.date);
    if (dueUntil && due && due > dueUntil) return;
    const customerId = inv.isDirect ? inv.customerId : soById.get(inv.soId)?.customerId || inv.customerId;
    const customer = custById.get(customerId);
    rows.push({ inv, customer, customerId, sisa, due, late: daysLate(due, today), category: categoryOf(customer) });
  });

  return CATEGORIES.map((cat) => {
    const groups = new Map();
    rows.filter((r) => r.category === cat.id).forEach((r) => {
      const key = r.customerId || "-";
      if (!groups.has(key)) groups.set(key, { key, name: r.customer?.name || "(pelanggan tidak ditemukan)", address: r.customer?.address || "", contact: r.customer?.contact || "", rows: [], total: 0 });
      const g = groups.get(key);
      g.rows.push(r);
      g.total += r.sisa;
    });
    const list = [...groups.values()].sort((a, b) => a.name.localeCompare(b.name, "id"));
    list.forEach((g) => g.rows.sort((a, b) => a.due.localeCompare(b.due) || String(a.inv.noFaktur).localeCompare(String(b.inv.noFaktur))));
    return { ...cat, groups: list, count: list.reduce((s, g) => s + g.rows.length, 0), total: list.reduce((s, g) => s + g.total, 0) };
  }).filter((c) => c.count > 0);
}
