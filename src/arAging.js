// =====================================================================
//  UMUR PIUTANG (AR AGING) — satu sumber aturan bucket & rekap per pelanggan
//  Dipakai oleh Laporan > Umur Piutang (App.jsx) dan Finance > Piutang > Rekap per Customer.
//  Umur dihitung dari tanggal faktur (belum ada field jatuh tempo di data faktur).
// =====================================================================

export const AGING_BUCKETS = [
  { id: "current", label: "0-30 Hari" },
  { id: "31-60", label: "31-60 Hari" },
  { id: "61-90", label: "61-90 Hari" },
  { id: "over90", label: "> 90 Hari" },
];

export const bucketLabel = (id) => AGING_BUCKETS.find((b) => b.id === id)?.label || id;

export function agingBucketOf(days) {
  if (days > 90) return "over90";
  if (days > 60) return "61-90";
  if (days > 30) return "31-60";
  return "current";
}

export function ageInDays(dateStr, todayStr) {
  const d = Math.floor((new Date(todayStr) - new Date(dateStr || todayStr)) / 86400000);
  return Number.isFinite(d) ? Math.max(0, d) : 0;
}

// rows: [{ inv, sisa, custId, custName }]  (sisa > 0, sudah dihitung sama seperti tab Piutang Finance)
// Hasil: grup per pelanggan (faktur terlama di atas) + total per bucket + grand total.
export function buildArRecap(rows, { today, customerId = "ALL", bucket = "ALL", query = "" } = {}) {
  const q = String(query || "").trim().toLowerCase();
  const emptyBuckets = () => ({ current: 0, "31-60": 0, "61-90": 0, over90: 0 });
  const map = new Map();
  const grand = { count: 0, total: 0, buckets: emptyBuckets() };

  (rows || []).forEach((r) => {
    const sisa = Number(r.sisa) || 0;
    if (sisa <= 0) return;
    const age = ageInDays(r.inv.date, today);
    const b = agingBucketOf(age);
    if (customerId !== "ALL" && (r.custId || "__unknown__") !== customerId) return;
    if (bucket !== "ALL" && b !== bucket) return;
    if (q && !`${r.inv.noFaktur || ""} ${r.custName || ""}`.toLowerCase().includes(q)) return;

    const key = r.custId || "__unknown__";
    if (!map.has(key)) map.set(key, { key, name: r.custName || "-", count: 0, total: 0, buckets: emptyBuckets(), invoices: [] });
    const g = map.get(key);
    g.count += 1;
    g.total += sisa;
    g.buckets[b] += sisa;
    g.invoices.push({ inv: r.inv, sisa, age, bucket: b });

    grand.count += 1;
    grand.total += sisa;
    grand.buckets[b] += sisa;
  });

  const groups = [...map.values()].map((g) => ({
    ...g,
    invoices: g.invoices.sort((a, b) => new Date(a.inv.date) - new Date(b.inv.date) || String(a.inv.noFaktur).localeCompare(String(b.inv.noFaktur))),
  })).sort((a, b) => b.total - a.total);

  return { groups, grand };
}
