// =====================================================================
//  JURNAL OTOMATIS
//  Dihitung ULANG dari transaksi yang sudah ada setiap kali dibuka (tidak disimpan),
//  jadi mengubah / membatalkan transaksi otomatis ikut mengubah jurnalnya.
//  Hanya transaksi bertanggal >= settings.startDate yang dijurnal; sebelum itu dianggap
//  sudah tercakup di Saldo Awal.
//
//  Ringkasan jurnal:
//   Faktur jual   : D Piutang (total) + D Fee ; K Penjualan (DPP) + K PPN Keluaran + K Ongkir
//                   D Uang Muka / K Piutang (DP yang dipakai) ; D HPP / K Persediaan
//   Retur jual    : D Retur Penjualan + D/K PPN Keluaran ; K Piutang (nilai retur di subledger)
//   Terima bayar  : D Kas/Bank + D PPN (dipungut) / PPh dimuka / beban admin ; K Piutang
//   DP pelanggan  : D Kas/Bank ; K Uang Muka Pelanggan
//   Faktur beli   : D Persediaan (DPP) + D PPN Masukan + D Ongkir ; K Hutang (total) + K Pendapatan lain (fee)
//   Retur beli    : D Hutang ; K Persediaan (nilai retur)
//   Bayar supplier: D Hutang ; K Kas/Bank
//   Biaya         : D Beban ; K Kas/Bank   (sewa dimuka: D Sewa Dimuka, lalu amortisasi bulanan)
//   Pemusnahan    : D Beban Pemusnahan ; K Persediaan
//   Opname stok   : D/K Persediaan ; K/D Selisih Stok
//   Setor PPN     : D PPN Keluaran ; K Kas/Bank   (PPN Masukan bulanan dikompensasikan otomatis)
//   Saldo awal    : sesuai isian (sisi normal tiap akun); selisihnya otomatis ke Saldo Laba Ditahan
// =====================================================================
import { AC, EXPENSE_ACCOUNT, DEFAULT_CASH_ACCOUNTS, allAccounts, normalSide } from "./coa";

const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const lastDayOf = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const pad = (n) => String(n).padStart(2, "0");

export function buildJournals(data, h, settings) {
  const start = settings?.startDate || "";
  const today = h.today;
  const entries = [];
  const problems = [];
  if (!start) return { entries, problems: ["Tanggal mulai pembukuan belum diatur."] };

  const cash = settings.cashAccounts?.length ? settings.cashAccounts : DEFAULT_CASH_ACCOUNTS;
  const firstOf = (kind) => (cash.find((c) => c.kind === kind) || cash[0]).code;
  const groupOfTax = (t) => (t && t !== "none" ? "ppn" : "nonppn");
  // Rekening bank untuk kelompok faktur (PPN -> rekening PT, Non-PPN -> rekening owner); cadangan: bank pertama
  const bankFor = (group) => (cash.find((c) => c.kind === "bank" && c.group === group) || cash.find((c) => c.kind === "bank") || cash[0]).code;
  const accountOfPayment = (p, taxType) => {
    const hit = cash.find((c) => c.id === p.accountId);
    if (hit) return hit.code;
    if (p.method === "Tunai") return firstOf("kas");
    return bankFor(groupOfTax(taxType));
  };
  const defaultPayAccount = bankFor("ppn");

  const add = (e) => {
    if (!e.date || e.date < start) return;
    const lines = e.lines.map((l) => ({ code: l.code, debit: Math.max(0, num(l.debit)), credit: Math.max(0, num(l.credit)), note: l.note || "" }))
      .filter((l) => l.debit > 0.004 || l.credit > 0.004);
    if (!lines.length) return;
    const d = lines.reduce((s, l) => s + l.debit, 0), k = lines.reduce((s, l) => s + l.credit, 0);
    entries.push({ ...e, lines, balanced: Math.abs(d - k) < 1 });
  };
  const dr = (code, amount, note) => ({ code, debit: amount, credit: 0, note });
  const cr = (code, amount, note) => ({ code, debit: 0, credit: amount, note });
  const custName = (id) => h.nameOf?.("customer", id) || "";
  const suppName = (id) => h.nameOf?.("supplier", id) || "";

  // ---- Saldo awal ----
  const ob = settings.opening || {};
  const obLines = Object.entries(ob).filter(([, v]) => Math.abs(num(v)) > 0.004).map(([code, v]) => ({ code, v: num(v) }));
  if (obLines.length) {
    // Saldo awal diisi sesuai sisi normal akun (aset di debit, hutang/modal di kredit); minus = sisi sebaliknya
    const accs = new Map(allAccounts(settings).map((a) => [a.code, a]));
    const lines = obLines.map(({ code, v }) => {
      const debitSide = (normalSide(accs.get(code)) === "D") === (v > 0);
      return debitSide ? dr(code, Math.abs(v)) : cr(code, Math.abs(v));
    });
    const diff = lines.reduce((s, l) => s + l.debit - l.credit, 0);
    if (Math.abs(diff) >= 0.5) lines.push(diff > 0 ? cr(AC.LABA_DITAHAN, diff, "Penyeimbang saldo awal") : dr(AC.LABA_DITAHAN, -diff, "Penyeimbang saldo awal"));
    entries.push({ id: "opening", date: start, type: "saldo_awal", ref: "Saldo Awal", memo: `Saldo awal per ${start}`, lines: lines.filter((l) => l.debit > 0.004 || l.credit > 0.004), balanced: true, openingEntry: true });
  }

  // ---- Penjualan ----
  (data.invoices || []).forEach((inv) => {
    if (!inv.date) { problems.push(`Faktur ${inv.noFaktur || inv.id} tidak punya tanggal`); return; }
    const bill = h.computeBill(inv);
    const profit = h.invoiceProfit(inv);
    const so = (data.sos || []).find((s) => s.id === inv.soId);
    const name = custName(inv.isDirect ? inv.customerId : so?.customerId || inv.customerId);
    const dp = num(h.invoiceDPAmount(inv));
    const diskonD = num(h.diskonDPP ? h.diskonDPP(bill) : 0);
    const lines = [
      dr(AC.PIUTANG, bill.total), dr(AC.FEE_PENJUALAN, bill.fee),
      // Penjualan dicatat sebelum diskon; diskon faktur di akun kontra tersendiri (netonya = DPP)
      cr(AC.PENJUALAN, bill.dpp + diskonD), dr(AC.DISKON_PENJUALAN, diskonD, "Diskon faktur"),
      cr(AC.PPN_KELUARAN, bill.ppn), cr(AC.PENDAPATAN_ONGKIR, bill.ongkir),
    ];
    if (dp > 0) { lines.push(dr(AC.UANG_MUKA_PELANGGAN, dp), cr(AC.PIUTANG, dp)); }
    // HPP penuh saat faktur; HPP barang yang diretur dibalik pada tanggal retur (lihat jurnal retur penjualan)
    const cogs = profit.invCogs != null ? num(profit.invCogs) : num(profit.cogsNet);
    if (cogs > 0) lines.push(dr(AC.HPP, cogs), cr(AC.PERSEDIAAN, cogs));
    add({ id: `jual:${inv.id}`, date: inv.date, type: "penjualan", ref: inv.noFaktur, memo: `Penjualan ${name}`.trim(), lines });
  });

  // ---- Retur penjualan (per retur, dinilai pada tanggal retur) ----
  (data.invoices || []).forEach((inv) => {
    const rets = (data.returns || []).filter((r) => r.invoiceId === inv.id);
    if (!rets.length) return;
    const profit = h.invoiceProfit(inv);
    const subTotal = num(h.invoiceReturnedAmount(inv.id));
    if (subTotal <= 0) return;
    const ratio = num(profit.retVal) / subTotal; // nilai subledger (harga item) -> DPP
    const invCogs = num(profit.invCogs), retCogs = Math.min(num(profit.retCogs), invCogs);
    rets.forEach((r) => {
      const gross = (r.items || []).reduce((s, it) => s + num(it.qty) * num(it.unitPrice), 0);
      const dpp = gross * ratio;
      const diff = gross - dpp; // selisih ke PPN Keluaran (D jika positif)
      const cogsBack = retCogs * (gross / subTotal); // bagian HPP yang dikembalikan oleh retur ini
      add({ id: `returjual:${r.id}`, date: r.date || inv.date, type: "retur_jual", ref: r.noRetur || inv.noFaktur, memo: `Retur penjualan ${inv.noFaktur}`,
        lines: [dr(AC.RETUR_PENJUALAN, dpp), diff >= 0 ? dr(AC.PPN_KELUARAN, diff) : cr(AC.PPN_KELUARAN, -diff), cr(AC.PIUTANG, gross),
          dr(AC.PERSEDIAAN, cogsBack, "Barang retur kembali ke stok"), cr(AC.HPP, cogsBack)] });
    });
  });

  // ---- Penerimaan pembayaran & DP pelanggan ----
  (data.paymentsIn || []).forEach((p) => {
    if (p.type === "DP") {
      const so = (data.sos || []).find((s) => s.id === p.soId);
      const acc = accountOfPayment(p, so?.taxType);
      add({ id: `dp:${p.id}`, date: p.date, type: "dp", ref: so?.soNumber || "DP", memo: `DP ${custName(so?.customerId)}`.trim(), lines: [dr(acc, num(p.amount)), cr(AC.UANG_MUKA_PELANGGAN, num(p.amount))] });
      return;
    }
    const inv = (data.invoices || []).find((i) => i.id === p.invoiceId);
    const acc = accountOfPayment(p, inv?.taxType);
    const pot = (k) => h.potonganOf(p, k);
    const lines = [
      dr(acc, num(p.amount)), dr(AC.PPN_KELUARAN, pot("ppn"), "PPN dipungut pelanggan"),
      dr(AC.PPH_DIMUKA, pot("pph22") + pot("pph23"), "PPh dipotong pelanggan"),
      dr(AC.ADMIN_BANK, pot("admin")), dr(AC.POTONGAN_LAIN, pot("lain")), cr(AC.PIUTANG, h.settledAmount(p)),
    ];
    add({ id: `terima:${p.id}`, date: p.date, type: "terima", ref: inv?.noFaktur || "Pembayaran", memo: "Penerimaan pembayaran piutang", lines });
  });

  // ---- Pembelian ----
  (data.pInvoices || []).forEach((pi) => {
    if (!pi.date) { problems.push(`Faktur pembelian ${pi.noFaktur || pi.id} tidak punya tanggal`); return; }
    const bill = h.computeBill(pi);
    add({ id: `beli:${pi.id}`, date: pi.date, type: "pembelian", ref: pi.noFaktur, memo: `Pembelian ${suppName(pi.supplierId)}`.trim(),
      lines: [dr(AC.PERSEDIAAN, bill.dpp), dr(AC.PPN_MASUKAN, bill.ppn), dr(AC.ONGKIR_PEMBELIAN, bill.ongkir), cr(AC.HUTANG, bill.total), cr(AC.PENDAPATAN_LAIN, bill.fee, "Fee / potongan supplier")] });
  });
  (data.pReturns || []).forEach((r) => {
    const pi = (data.pInvoices || []).find((x) => x.id === r.pInvoiceId);
    const v = (r.items || []).reduce((s, it) => s + num(it.qty) * num(it.unitPrice), 0);
    add({ id: `returbeli:${r.id}`, date: r.date || pi?.date, type: "retur_beli", ref: r.noRetur || pi?.noFaktur, memo: `Retur pembelian ${pi?.noFaktur || ""}`.trim(), lines: [dr(AC.HUTANG, v), cr(AC.PERSEDIAAN, v)] });
  });
  (data.paymentsOut || []).forEach((p) => {
    const pi = (data.pInvoices || []).find((x) => x.id === p.pInvoiceId);
    add({ id: `bayar:${p.id}`, date: p.date, type: "bayar", ref: pi?.noFaktur || "Pembayaran", memo: `Pembayaran ke ${suppName(pi?.supplierId)}`.trim(), lines: [dr(AC.HUTANG, num(p.amount)), cr(accountOfPayment(p, pi?.taxType), num(p.amount))] });
  });

  // ---- Biaya operasional ----
  (data.expenses || []).forEach((e) => {
    const amt = num(e.amount);
    const pay = cr(e.accountId ? (cash.find((c) => c.id === e.accountId)?.code || defaultPayAccount) : defaultPayAccount, amt);
    if (e.category === h.prepaidCategory) {
      add({ id: `biaya:${e.id}`, date: e.date, type: "biaya", ref: e.category, memo: e.note || "Sewa dibayar di muka", lines: [dr(AC.SEWA_DIMUKA, amt), pay] });
      const [y0, m0] = String(e.date || "").split("-").map(Number);
      if (!y0 || !m0) return;
      for (let k = 0; k < 12; k++) {
        const idx = m0 - 1 + k, y = y0 + Math.floor(idx / 12), m = idx % 12;
        // Beban sewa diakui sejak awal tiap bulan (bulan pertama: tanggal bayar), sama dengan Laba Rugi
        const date = k === 0 ? e.date : `${y}-${pad(m + 1)}-01`;
        if (date > today) break;
        add({ id: `amort:${e.id}:${k}`, date, type: "amortisasi", ref: "Amortisasi sewa", memo: `Amortisasi sewa ${k + 1}/12`, lines: [dr(AC.SEWA, amt / 12), cr(AC.SEWA_DIMUKA, amt / 12)] });
      }
      return;
    }
    add({ id: `biaya:${e.id}`, date: e.date, type: "biaya", ref: e.category || "Biaya", memo: e.note || e.category || "Biaya operasional", lines: [dr(EXPENSE_ACCOUNT[e.category] || AC.BEBAN_LAIN, amt), pay] });
  });

  // ---- Pemusnahan stok ----
  (data.disposals || []).forEach((d) => {
    const v = h.disposalValue(d);
    add({ id: `musnah:${d.id}`, date: d.date, type: "pemusnahan", ref: d.noBA, memo: `Pemusnahan stok (${d.reason || "-"})`, lines: [dr(AC.PEMUSNAHAN, v), cr(AC.PERSEDIAAN, v)] });
  });

  // ---- Penyesuaian stok (opname): selisih qty x harga pokok batch ----
  (data.batches || []).forEach((b) => {
    (b.adjustLog || []).forEach((a) => {
      const v = num(a.delta) * num(b.costPrice);
      if (Math.abs(v) < 0.5) return;
      add({ id: `opname:${a.id}`, date: a.date, type: "opname", ref: "Opname", memo: `Penyesuaian stok batch ${b.batchNo || "-"}${a.reason ? ` (${a.reason})` : ""}`,
        lines: v > 0 ? [dr(AC.PERSEDIAAN, v), cr(AC.SELISIH_STOK, v)] : [dr(AC.SELISIH_STOK, -v), cr(AC.PERSEDIAAN, -v)] });
    });
  });

  // ---- Setoran PPN & kompensasi PPN Masukan ----
  (settings.taxPayments || []).forEach((t) => {
    add({ id: `setor:${t.id}`, date: t.date, type: "setor_pajak", ref: "Setor PPN", memo: t.note || "Setoran PPN", taxId: t.id,
      lines: [dr(AC.PPN_KELUARAN, num(t.amount)), cr(t.accountId ? (cash.find((c) => c.id === t.accountId)?.code || defaultPayAccount) : defaultPayAccount, num(t.amount))] });
  });
  {
    // PPN Masukan tiap bulan yang sudah lewat dikompensasikan ke PPN Keluaran (hasilnya = kurang/lebih bayar bulan itu)
    const byMonth = {};
    entries.forEach((e) => {
      if (e.type === "kompensasi_ppn") return;
      e.lines.forEach((l) => { if (l.code === AC.PPN_MASUKAN) { const m = e.date.slice(0, 7); byMonth[m] = (byMonth[m] || 0) + l.debit - l.credit; } });
    });
    Object.entries(byMonth).forEach(([m, v]) => {
      const [y, mo] = m.split("-").map(Number);
      const date = `${m}-${pad(lastDayOf(y, mo - 1))}`;
      if (date > today || Math.abs(v) < 0.5) return;
      add({ id: `kompensasi:${m}`, date, type: "kompensasi_ppn", ref: "Kompensasi PPN", memo: `PPN Masukan ${m} dikompensasikan ke PPN Keluaran`,
        lines: v > 0 ? [dr(AC.PPN_KELUARAN, v), cr(AC.PPN_MASUKAN, v)] : [dr(AC.PPN_MASUKAN, -v), cr(AC.PPN_KELUARAN, -v)] });
    });
  }

  // ---- Jurnal manual ----
  (settings.manual || []).forEach((m) => add({ id: `manual:${m.id}`, date: m.date, type: "manual", ref: m.ref || "Manual", memo: m.memo, manualId: m.id,
    lines: (m.lines || []).map((l) => ({ code: l.code, debit: num(l.debit), credit: num(l.credit), note: l.note })) }));

  entries.sort((a, b) => a.date.localeCompare(b.date) || a.id.localeCompare(b.id));
  entries.filter((e) => !e.balanced).forEach((e) => problems.push(`Jurnal ${e.ref} (${e.date}) tidak seimbang`));
  return { entries, problems };
}

// Saldo tiap akun dari kumpulan jurnal (positif = sesuai sisi normalnya)
export function accountBalances(entries, accounts, upTo) {
  const raw = {};
  entries.forEach((e) => { if (upTo && e.date > upTo) return; e.lines.forEach((l) => { raw[l.code] = (raw[l.code] || 0) + l.debit - l.credit; }); });
  return Object.fromEntries(Object.entries(raw).map(([code, v]) => [code, v]));
}
