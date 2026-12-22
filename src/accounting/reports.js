// =====================================================================
//  LAPORAN AKUNTANSI DARI JURNAL: Buku Besar, Neraca Saldo, Neraca, Arus Kas
//  Semua dihitung dari `entries` hasil buildJournals (jurnal otomatis + manual + saldo awal),
//  jadi angkanya selalu sama dengan tab Jurnal dan Kas & Bank.
//  entries[i] = { date, type, ref, memo, lines: [{ code, debit, credit }] }
// =====================================================================
import { normalSide } from "./coa";

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

// Saldo mentah (debit - kredit) per kode akun sampai tanggal asOf
export function rawBalances(entries, asOf) {
  const raw = {};
  (entries || []).forEach((e) => {
    if (asOf && e.date > asOf) return;
    e.lines.forEach((l) => { raw[l.code] = (raw[l.code] || 0) + num(l.debit) - num(l.credit); });
  });
  return raw;
}

// ---------------- BUKU BESAR ----------------
export function ledgerFor(entries, account, from, to) {
  const sign = normalSide(account) === "D" ? 1 : -1;
  let openingRaw = 0;
  const rows = [];
  (entries || []).forEach((e) => {
    const mine = e.lines.filter((l) => l.code === account.code);
    if (!mine.length) return;
    const debit = mine.reduce((s, l) => s + num(l.debit), 0);
    const credit = mine.reduce((s, l) => s + num(l.credit), 0);
    if (from && e.date < from) openingRaw += debit - credit;
    else if (!to || e.date <= to) rows.push({ date: e.date, ref: e.ref, memo: e.memo, type: e.type, debit, credit });
  });
  let run = openingRaw * sign;
  const out = rows.map((r) => { run += (r.debit - r.credit) * sign; return { ...r, balance: run }; });
  return {
    opening: openingRaw * sign,
    rows: out,
    debit: rows.reduce((s, r) => s + r.debit, 0),
    credit: rows.reduce((s, r) => s + r.credit, 0),
    closing: run,
  };
}

// ---------------- NERACA SALDO ----------------
export function trialBalance(entries, accounts, asOf) {
  const raw = rawBalances(entries, asOf);
  const known = new Set(accounts.map((a) => a.code));
  const list = [
    ...accounts.map((a) => ({ code: a.code, name: a.name, type: a.type, raw: raw[a.code] || 0 })),
    ...Object.keys(raw).filter((c) => !known.has(c)).map((c) => ({ code: c, name: "(akun tidak dikenal)", type: "", raw: raw[c] })),
  ].sort((a, b) => a.code.localeCompare(b.code));
  const rows = list.map((r) => ({ ...r, debit: r.raw > 0.004 ? r.raw : 0, credit: r.raw < -0.004 ? -r.raw : 0 }));
  const debit = rows.reduce((s, r) => s + r.debit, 0);
  const credit = rows.reduce((s, r) => s + r.credit, 0);
  return { rows, debit, credit, diff: debit - credit };
}

// ---------------- NERACA ----------------
const isFixedAsset = (code) => /^1-[3-9]/.test(code);
const isLongTermLiab = (code) => /^2-[2-9]/.test(code);
const PNL_TYPES = new Set(["pendapatan", "hpp", "beban"]);

export function balanceSheet(entries, accounts, asOf) {
  const raw = rawBalances(entries, asOf);
  const signed = (a) => { const r = raw[a.code] || 0; return normalSide(a) === "D" ? r : -r; };
  const pick = (pred) => accounts.filter(pred).map((a) => ({ code: a.code, name: a.name, amount: signed(a) })).filter((l) => Math.abs(l.amount) >= 0.5);
  const sum = (ls) => ls.reduce((s, l) => s + l.amount, 0);

  const asetLancar = pick((a) => a.type === "aset" && !isFixedAsset(a.code));
  const asetTetap = pick((a) => a.type === "aset" && isFixedAsset(a.code));
  const liabPendek = pick((a) => a.type === "liabilitas" && !isLongTermLiab(a.code));
  const liabPanjang = pick((a) => a.type === "liabilitas" && isLongTermLiab(a.code));
  const ekuitasAkun = pick((a) => a.type === "ekuitas");
  // Laba (rugi) berjalan = semua akun pendapatan, HPP, beban sejak mulai pembukuan (belum ditutup ke Laba Ditahan)
  const labaBerjalan = -accounts.filter((a) => PNL_TYPES.has(a.type)).reduce((s, a) => s + (raw[a.code] || 0), 0);
  const ekuitas = [...ekuitasAkun, ...(Math.abs(labaBerjalan) >= 0.5 ? [{ code: "", name: "Laba (Rugi) Berjalan", amount: labaBerjalan, derived: true }] : [])];

  const totalAset = sum(asetLancar) + sum(asetTetap);
  const totalLiab = sum(liabPendek) + sum(liabPanjang);
  const totalEkuitas = sum(ekuitas);
  return {
    asetLancar, asetTetap, liabPendek, liabPanjang, ekuitas,
    totalAsetLancar: sum(asetLancar), totalAsetTetap: sum(asetTetap), totalAset,
    totalLiabPendek: sum(liabPendek), totalLiabPanjang: sum(liabPanjang), totalLiab,
    totalEkuitas, totalLiabEkuitas: totalLiab + totalEkuitas,
    diff: totalAset - (totalLiab + totalEkuitas),
  };
}

// ---------------- ARUS KAS (metode langsung, dari mutasi akun kas & bank) ----------------
export function cashFlow(entries, accounts, from, to) {
  const cashCodes = new Set(accounts.filter((a) => a.cash).map((a) => a.code));
  const sections = { operasi: {}, investasi: {}, pendanaan: {} };
  const order = { operasi: [], investasi: [], pendanaan: [] };
  let opening = 0;

  const put = (section, label, amount) => {
    if (!(label in sections[section])) { sections[section][label] = 0; order[section].push(label); }
    sections[section][label] += amount;
  };

  (entries || []).forEach((e) => {
    const cashLines = e.lines.filter((l) => cashCodes.has(l.code));
    if (!cashLines.length) return;
    const delta = cashLines.reduce((s, l) => s + num(l.debit) - num(l.credit), 0);
    // Saldo awal dan semua mutasi sebelum periode = saldo kas awal
    if (e.type === "saldo_awal" || (from && e.date < from)) { opening += delta; return; }
    if (to && e.date > to) return;
    if (Math.abs(delta) < 0.5) return; // pindah antar kas/bank: tidak mengubah total kas

    if (e.type === "terima" || e.type === "dp") return put("operasi", "Penerimaan dari pelanggan (termasuk DP)", delta);
    if (e.type === "bayar") return put("operasi", "Pembayaran ke supplier", delta);
    if (e.type === "setor_pajak") return put("operasi", "Setoran PPN", delta);
    if (e.type === "opname") return put("operasi", "Lain-lain operasional", delta);
    if (e.type === "biaya") return put("operasi", "Pembayaran biaya operasional", delta);
    if (e.type === "manual") {
      const counter = e.lines.filter((l) => !cashCodes.has(l.code)).sort((a, b) => (num(b.debit) + num(b.credit)) - (num(a.debit) + num(a.credit)))[0];
      const code = counter?.code || "";
      if (/^3-/.test(code)) return put("pendanaan", delta > 0 ? "Setoran modal" : "Prive / dividen", delta);
      if (/^2-[2-9]/.test(code)) return put("pendanaan", delta > 0 ? "Penerimaan pinjaman" : "Pembayaran pinjaman", delta);
      if (/^1-[3-9]/.test(code)) return put("investasi", delta < 0 ? "Pembelian aset tetap" : "Penjualan aset tetap", delta);
      return put("operasi", "Lain-lain (jurnal manual)", delta);
    }
    return put("operasi", "Lain-lain operasional", delta);
  });

  const build = (key) => {
    const lines = order[key].map((label) => ({ label, amount: sections[key][label] })).filter((l) => Math.abs(l.amount) >= 0.5);
    return { lines, total: lines.reduce((s, l) => s + l.amount, 0) };
  };
  const operasi = build("operasi"), investasi = build("investasi"), pendanaan = build("pendanaan");
  const net = operasi.total + investasi.total + pendanaan.total;
  return { operasi, investasi, pendanaan, net, opening, closing: opening + net };
}
