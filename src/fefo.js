// =====================================================================
//  ATURAN FEFO (First Expired First Out) — SATU SUMBER untuk semua alur stok keluar
//  Dipakai oleh: Surat Jalan, Faktur Penjualan langsung, Retur Penjualan, validasi ED penerimaan.
//  Semua fungsi `...Working` memutasi salinan batch (`working`) milik pemanggil; simpan lewat saveBatches(working).
// =====================================================================

// Masa simpan minimal saat menerima barang; di bawah ini user diberi peringatan (hari)
export const MIN_RECEIVE_SHELF_DAYS = 180;

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isValidISODate = (s) => ISO.test(String(s || "")) && !Number.isNaN(new Date(s).getTime());
export const daysBetween = (fromISO, toISO) => Math.floor((new Date(toISO) - new Date(fromISO)) / 86400000);

// Urutan FEFO: ED terdekat dulu; ED sama -> yang diterima lebih dulu (FIFO); selebihnya urutan data
export function compareFEFO(a, b) {
  const d = String(a.expiryDate || "").localeCompare(String(b.expiryDate || ""));
  if (d) return d;
  return String(a.receivedDate || "").localeCompare(String(b.receivedDate || ""));
}

// Batch boleh dijual: ada stok, bukan karantina, ED valid dan belum lewat
export const isSellable = (b, asOf) => Number(b.qty) > 0 && !b.quarantine && isValidISODate(b.expiryDate) && b.expiryDate >= asOf;

// Alokasi FEFO dari `working` (qty batch langsung dikurangi). Mengembalikan { allocations, shortfall }.
export function allocateFromWorking(working, productId, qty, asOf) {
  const avail = working.filter((b) => b.productId === productId && isSellable(b, asOf)).sort(compareFEFO);
  let remaining = Number(qty) || 0;
  const allocations = [];
  for (const b of avail) {
    if (remaining <= 0) break;
    const take = Math.min(b.qty, remaining);
    allocations.push({ batchId: b.id, batchNo: b.batchNo, expiryDate: b.expiryDate, qty: take });
    b.qty -= take; remaining -= take;
  }
  return { allocations, shortfall: remaining };
}

// Penjelasan bila stok "ada tapi tidak bisa dialokasikan" (karantina / kedaluwarsa / ED tidak valid)
export function shortageHint(working, productId, asOf) {
  let quarantine = 0, expired = 0, noExpiry = 0;
  working.forEach((b) => {
    if (b.productId !== productId || !(Number(b.qty) > 0) || isSellable(b, asOf)) return;
    if (b.quarantine) quarantine += b.qty;
    else if (!isValidISODate(b.expiryDate)) noExpiry += b.qty;
    else expired += b.qty;
  });
  const parts = [];
  if (quarantine) parts.push(`${quarantine} karantina`);
  if (expired) parts.push(`${expired} kedaluwarsa`);
  if (noExpiry) parts.push(`${noExpiry} tanpa ED valid`);
  return parts.length ? ` (stok yang tidak bisa dijual: ${parts.join(", ")})` : "";
}

// ---------- Edit dokumen: pertahankan batch yang sudah dialokasikan ----------
// Alokasi lama jangan dihitung ulang dari nol (batch di dokumen yang sudah dicetak/dikirim tidak boleh berubah diam-diam).
export const makePool = (allocations) => (allocations || []).map((a) => ({ ...a, qty: Number(a.qty) || 0 })).filter((a) => a.qty > 0);

// Ambil sebanyak `qty` dari alokasi lama (ED terdekat dipertahankan); sisanya tetap di pool untuk dilepas.
export function takeFromPool(pool, qty, working) {
  const edOf = (a) => a.expiryDate || working.find((b) => b.id === a.batchId)?.expiryDate || "9999-12-31";
  pool.sort((a, b) => edOf(a).localeCompare(edOf(b)));
  const kept = [];
  let need = Number(qty) || 0;
  for (const a of pool) {
    if (need <= 0) break;
    if (a.qty <= 0 || !working.some((b) => b.id === a.batchId)) continue; // batch sudah tidak ada: tidak bisa dipertahankan
    const take = Math.min(a.qty, need);
    kept.push({ batchId: a.batchId, batchNo: a.batchNo, expiryDate: a.expiryDate, qty: take });
    a.qty -= take; need -= take;
  }
  return { kept, need };
}

// Kembalikan sisa alokasi lama (yang tidak dipakai lagi) ke stok batch asalnya
export function releasePool(pool, working) {
  pool.forEach((a) => {
    if (a.qty > 0) { const b = working.find((x) => x.id === a.batchId); if (b) b.qty += a.qty; }
    a.qty = 0;
  });
}

export function mergeAllocations(list) {
  const map = new Map();
  list.forEach((a) => { const k = a.batchId; if (map.has(k)) map.get(k).qty += a.qty; else map.set(k, { ...a }); });
  return [...map.values()];
}

// ---------- Retur: kembalikan ke batch asal hanya sebesar sisa yang belum dikembalikan ----------
export function restockedFromReturns(returnsList, productId) {
  const out = [];
  (returnsList || []).forEach((r) => (r.items || []).forEach((it) => {
    if (it.productId === productId) (it.restockedBatches || []).forEach((x) => out.push({ batchId: x.batchId, qty: Number(x.qty) || 0 }));
  }));
  return out;
}

// Sisa alokasi = qty dikirim dikurangi yang sudah dikembalikan ke batch yang sama (retur sebelumnya)
export function outstandingAllocations(allocations, restocked) {
  const used = {};
  (restocked || []).forEach((r) => { used[r.batchId] = (used[r.batchId] || 0) + (Number(r.qty) || 0); });
  return (allocations || []).map((a) => {
    const take = Math.min(a.qty, used[a.batchId] || 0);
    used[a.batchId] = (used[a.batchId] || 0) - take;
    return { ...a, qty: a.qty - take };
  }).filter((a) => a.qty > 0);
}

export function restockInto(working, outstanding, qty, reverse = false) {
  const list = reverse ? [...outstanding].reverse() : outstanding;
  let remaining = Number(qty) || 0;
  const restocked = [];
  for (const a of list) {
    if (remaining <= 0) break;
    const b = working.find((x) => x.id === a.batchId);
    if (!b) continue;
    const take = Math.min(a.qty, remaining);
    b.qty += take;
    restocked.push({ batchId: a.batchId, batchNo: a.batchNo, qty: take });
    remaining -= take;
  }
  return { restocked, remaining };
}

// ---------- Validasi tanggal expiry saat barang masuk ----------
// ref = tanggal penerimaan. level: "error" (tolak), "warn" (minta konfirmasi), "ok".
export function checkExpiry(expiryDate, ref, minDays = MIN_RECEIVE_SHELF_DAYS) {
  if (!isValidISODate(expiryDate)) return { level: "error", message: "tanggal expiry belum diisi atau formatnya tidak valid (YYYY-MM-DD)" };
  const days = daysBetween(ref, expiryDate);
  if (days < 0) return { level: "error", message: `barang sudah kedaluwarsa (${expiryDate})`, days };
  if (days < minDays) return { level: "warn", message: `sisa masa simpan hanya ${days} hari (expiry ${expiryDate})`, days };
  return { level: "ok", days };
}

// ---------- Retur ke supplier: kurangi stok HANYA dari batch asal, dan jangan lebih dari stok yang ada ----------
// refs = [{ batchId, batchNo, productId }] batch asal penerimaan; hasil: { deducted, remaining } (remaining > 0 = stok batch tidak cukup)
export function deductInto(working, refs, qty) {
  let remaining = Number(qty) || 0;
  const deducted = [];
  for (const r of refs) {
    if (remaining <= 0) break;
    const b = working.find((x) => x.id === r.batchId || (r.batchNo && x.batchNo === r.batchNo && x.productId === r.productId));
    if (!b || !(b.qty > 0)) continue;
    const take = Math.min(b.qty, remaining);
    b.qty -= take;
    deducted.push({ batchId: b.id, batchNo: b.batchNo, qty: take });
    remaining -= take;
  }
  return { deducted, remaining };
}

// Batalkan retur supplier: kembalikan persis ke batch yang tadi dikurangi
export function restoreDeducted(working, deducted) {
  (deducted || []).forEach((d) => { const b = working.find((x) => x.id === d.batchId); if (b) b.qty += Number(d.qty) || 0; });
}
