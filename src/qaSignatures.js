import { doc, setDoc, getDoc, getDocs, onSnapshot, collection, writeBatch, query, where } from "firebase/firestore";
import { db } from "./firebase";
import { addSignatureToCache, officerScopeKinds } from "./qa";

// =====================================================================
//  TANDA TANGAN DIGITAL APJ / PJT
//
//  Status "disetujui" di dokumen (qaReview) bisa diubah siapa saja yang
//  bisa nulis dokumennya. Supaya nggak bisa dipalsukan, tiap keputusan
//  APJ/PJT juga dicatat di koleksi erp_qa_signatures. Rules cuma
//  mengizinkan catatan itu dibuat oleh email petugas itu sendiri, dan
//  cuma kalau emailnya terdaftar sebagai APJ/PJT di erp_qa_roles (yang
//  cuma bisa diubah Super Admin). Catatan nggak bisa diubah/dihapus.
//
//  Aplikasi baru menganggap dokumen "disetujui" kalau ada tanda tangannya.
// =====================================================================

const SIGS = "erp_qa_signatures";
const ROLES = "erp_qa_roles";

// Penanda tanda tangan legacy sudah dibuat. Sebelum itu verifikasi belum dinyalakan.
export function watchBackfill(onDone, onError) {
  return onSnapshot(doc(db, "erp_meta", "qaSignatures"), (snap) => onDone(!!(snap.exists() && snap.data().backfilledAt)), (e) => onError && onError(e));
}

// Tanda tangan tidak pernah diubah/dihapus (rules), jadi cukup dibaca SEKALI per perangkat lalu disimpan
// di browser. Berikutnya hanya tanda tangan baru yang dibaca (hemat kuota baca Firestore).
// Setiap 3 hari dibaca ulang penuh sebagai pengaman.
const SIG_CACHE_KEY = "erp-sig-cache-v1";
const SIG_FULL_REFRESH_MS = 3 * 24 * 3600 * 1000;
const SIG_OVERLAP_MS = 10 * 60 * 1000; // toleransi selisih jam antar perangkat
function readSigCache() {
  try {
    const c = JSON.parse(localStorage.getItem(SIG_CACHE_KEY) || "null");
    if (c && Array.isArray(c.list) && c.fullAt && Date.now() - c.fullAt < SIG_FULL_REFRESH_MS) return c;
  } catch { /* abaikan */ }
  return null;
}
function writeSigCache(list, fullAt) {
  try { localStorage.setItem(SIG_CACHE_KEY, JSON.stringify({ list, fullAt })); } catch { /* penuh/diblokir: tidak apa-apa */ }
}
const sigStamp = (list) => list.reduce((m, x) => (x.at && x.at > m ? x.at : m), "");

export function subscribeSignatures(onData, onError) {
  let unsub = null, stopped = false;
  const fail = (e) => { console.warn("Tanda tangan QA tidak bisa dibaca:", e?.code || e); if (onError) onError(e); };
  (async () => {
    try {
      let cache = readSigCache();
      let map = new Map();
      let fullAt;
      if (cache) {
        cache.list.forEach((x) => map.set(x.id, x));
        fullAt = cache.fullAt;
        onData([...map.values()]);
      } else {
        const qs = await getDocs(collection(db, SIGS));
        qs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() }));
        fullAt = Date.now();
        writeSigCache([...map.values()], fullAt);
        if (stopped) return;
        onData([...map.values()]);
      }
      if (stopped) return;
      const stamp = sigStamp([...map.values()]);
      const since = stamp ? new Date(new Date(stamp).getTime() - SIG_OVERLAP_MS).toISOString() : "";
      unsub = onSnapshot(
        since ? query(collection(db, SIGS), where("at", ">", since)) : collection(db, SIGS),
        (qs) => {
          let changed = false;
          qs.forEach((d) => { if (!map.has(d.id)) { map.set(d.id, { id: d.id, ...d.data() }); changed = true; } });
          if (changed) { const list = [...map.values()]; writeSigCache(list, fullAt); onData(list); }
        },
        fail
      );
    } catch (e) { fail(e); }
  })();
  return () => { stopped = true; if (unsub) unsub(); };
}

// Untuk cadangan: baca semua tanda tangan / peran APJ-PJT (melempar error kalau gagal baca).
export async function loadSignaturesForBackup() {
  const qs = await getDocs(collection(db, SIGS));
  const out = []; qs.forEach((d) => out.push({ ...d.data(), id: d.id }));
  return out;
}
export async function loadRolesForBackup() {
  const qs = await getDocs(collection(db, ROLES));
  const out = []; qs.forEach((d) => out.push({ ...d.data(), id: d.id }));
  return out;
}

const sigId = () => "sig-" + Date.now().toString(36) + "-" + Math.random().toString(36).slice(2, 8);

// Buat tanda tangan keputusan. Mengembalikan id-nya (disimpan di qaReview[cls].sigId).
export async function createSignature({ docKind, docId, cls, status, by, byName, note, reviewCreatedAt }) {
  const id = sigId();
  const data = {
    docKind: String(docKind || ""), docId: String(docId), cls, status,
    by: String(by || "").toLowerCase(), byName: byName || "", note: note || "",
    reviewCreatedAt: reviewCreatedAt || "", at: new Date().toISOString(), legacy: false,
  };
  await setDoc(doc(db, SIGS, id), data);
  addSignatureToCache({ id, ...data });
  return id;
}

// Daftar APJ/PJT aktif per email -> erp_qa_roles. Dijalankan oleh Super Admin.
export function desiredRoles(officers, today = new Date().toISOString().slice(0, 10)) {
  const map = new Map();
  for (const o of officers || []) {
    const email = String(o?.email || "").trim().toLowerCase();
    if (!email || o.active === false) continue;
    if (o.validUntil && o.validUntil < today) continue;
    const classes = o.qaClass === "both" ? ["obat", "alkes"] : o.qaClass ? [o.qaClass] : [];
    const cur = map.get(email) || { classes: new Set(), kinds: new Set(), noExpiry: false, maxUntil: "" };
    classes.forEach((c) => cur.classes.add(c));
    officerScopeKinds(o).forEach((k) => cur.kinds.add(k));
    // Masa berlaku: ambil yang paling lama di antara entri petugas dengan email yang sama
    if (!o.validUntil) cur.noExpiry = true;
    else if (o.validUntil > cur.maxUntil) cur.maxUntil = o.validUntil;
    map.set(email, cur);
  }
  const out = {};
  for (const [email, v] of map) {
    if (!v.classes.size) continue;
    out[email] = { classes: [...v.classes].sort(), kinds: [...v.kinds].sort(), validUntil: v.noExpiry || !v.maxUntil ? null : new Date(v.maxUntil + "T23:59:59+07:00") };
  }
  return out;
}

export function subscribeRoles(onData, onError) {
  return onSnapshot(
    collection(db, ROLES),
    (qs) => { const m = {}; qs.forEach((d) => { m[d.id] = d.data(); }); onData(m); },
    (e) => { if (onError) onError(e); }
  );
}

const sameRole = (a, b) => {
  if (!a || !b) return false;
  const va = a.validUntil?.toMillis ? a.validUntil.toMillis() : a.validUntil ? new Date(a.validUntil).getTime() : null;
  const vb = b.validUntil?.toMillis ? b.validUntil.toMillis() : b.validUntil ? new Date(b.validUntil).getTime() : null;
  return JSON.stringify(a.classes || []) === JSON.stringify(b.classes || []) && JSON.stringify(a.kinds || []) === JSON.stringify(b.kinds || []) && va === vb;
};

export async function syncRoles(officers, current) {
  const want = desiredRoles(officers);
  const batch = writeBatch(db);
  let n = 0;
  for (const [email, r] of Object.entries(want)) {
    if (!sameRole(r, current?.[email])) { batch.set(doc(db, ROLES, email), { ...r, updatedAt: Date.now() }); n++; }
  }
  for (const email of Object.keys(current || {})) if (!want[email]) { batch.delete(doc(db, ROLES, email)); n++; }
  if (n) await batch.commit();
  return n;
}

// Sekali jalan saat fitur ini pertama aktif: persetujuan lama (sebelum ada tanda tangan)
// dicatat sebagai tanda tangan "legacy" oleh Super Admin, supaya dokumen lama tetap dianggap sah.
export async function backfillLegacySignatures(docsByKind) {
  const meta = doc(db, "erp_meta", "qaSignatures");
  const snap = await getDoc(meta);
  if (snap.exists() && snap.data().backfilledAt) return 0;
  const rows = [];
  for (const [kind, list] of Object.entries(docsByKind)) {
    for (const d of list || []) {
      const r = d?.qaReview;
      if (!r || !Array.isArray(r.required)) continue;
      for (const c of r.required) {
        const a = r[c];
        if (a && a.status === "approved" && !a.sigId) {
          rows.push([`legacy__${d.id}__${c}`, { docKind: kind, docId: String(d.id), cls: c, status: "approved", by: String(a.by || "").toLowerCase(), byName: a.byName || "", note: a.note || "", reviewCreatedAt: r.createdAt || "", at: a.at || "", legacy: true }]);
        }
      }
    }
  }
  for (let i = 0; i < rows.length; i += 400) {
    const batch = writeBatch(db);
    rows.slice(i, i + 400).forEach(([id, data]) => batch.set(doc(db, SIGS, id), data));
    await batch.commit();
  }
  await setDoc(meta, { backfilledAt: new Date().toISOString(), count: rows.length });
  rows.forEach(([id, data]) => addSignatureToCache({ id, ...data }));
  return rows.length;
}
