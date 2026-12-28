import React, { useMemo, useState } from "react";
import { TrendingUp, TrendingDown, Minus } from "lucide-react";
import { Eyebrow, Card, Badge, Field, TextInput, Select, ResponsiveTable } from "../components/UIComponents";

// =====================================================================
//  DASBOR MANAJER — hanya membaca data yang sudah ada (tidak menyimpan apa pun).
//  Filter di atas berlaku untuk semua tab. Pembanding kartu = periode yang sama di bulan sebelumnya.
// =====================================================================
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const pad = (n) => String(n).padStart(2, "0");
const lastDay = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m = 1..12
function shiftMonth(iso, delta) {
  const [y, m, d] = iso.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  const ny = Math.floor(idx / 12), nm = (idx % 12) + 1;
  return `${ny}-${pad(nm)}-${pad(Math.min(d, lastDay(ny, nm)))}`;
}
const ymOf = (iso) => (iso || "").slice(0, 7);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const ymLabel = (ym) => { const [y, m] = ym.split("-"); return `${MONTHS[Number(m) - 1]} ${y}`; };
const short = (v) => {
  const a = Math.abs(v);
  if (a >= 1e9) return `${(v / 1e9).toFixed(2).replace(".", ",")} M`;
  if (a >= 1e6) return `${(v / 1e6).toFixed(1).replace(".", ",")} jt`;
  if (a >= 1e3) return `${Math.round(v / 1e3)} rb`;
  return String(Math.round(v));
};

export default function ManagerDashboard(props) {
  const { invoices, paymentsIn, pInvoices, expenses, customers, sos, batches, products, invoiceTotal, invoiceSisa, invoiceReturnedAmount,
    pInvoiceTotal, findName, todayISO, fmtDate, fmtIDR, COLOR, settledAmount, stockByProduct, pos, pReceipts, suppliers, onNavigate } = props;

  const today = todayISO();
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`);
  const [to, setTo] = useState(today);
  const [custId, setCustId] = useState("");
  const [tax, setTax] = useState("");
  const [status, setStatus] = useState("");
  const [tab, setTab] = useState("ringkasan");

  const custOf = (inv) => (inv.isDirect ? inv.customerId : (sos || []).find((s) => s.id === inv.soId)?.customerId || inv.customerId);
  const custName = (inv) => findName(customers, custOf(inv)) || "-";
  const taxOk = (t) => !tax || (tax === "ppn" ? t && t !== "none" : !t || t === "none");
  const invOk = (inv) => (!custId || custOf(inv) === custId) && taxOk(inv.taxType);
  const invById = useMemo(() => new Map((invoices || []).map((i) => [i.id, i])), [invoices]);

  const allInv = useMemo(() => (invoices || []).filter(invOk), [invoices, custId, tax, sos]);
  const payOk = (p) => {
    if (p.type === "DP") { const so = (sos || []).find((s) => s.id === p.soId); return (!custId || so?.customerId === custId) && taxOk(so?.taxType); }
    const inv = invById.get(p.invoiceId);
    return inv ? invOk(inv) : !custId && !tax;
  };
  const allPay = useMemo(() => (paymentsIn || []).filter(payOk), [paymentsIn, invById, custId, tax, sos]);

  const inRange = (d, a, b) => d >= a && d <= b;
  const salesIn = (a, b) => allInv.filter((i) => inRange(i.date, a, b));
  const sum = (arr, f) => arr.reduce((s, x) => s + f(x), 0);
  const metrics = (a, b) => {
    const inv = salesIn(a, b);
    return {
      sales: sum(inv, (i) => invoiceTotal(i)),
      cash: sum(allPay.filter((p) => inRange(p.date, a, b)), (p) => num(p.amount)),
      purchase: sum((pInvoices || []).filter((p) => inRange(p.date, a, b) && taxOk(p.taxType) && !custId), (p) => pInvoiceTotal(p)),
      count: inv.length,
    };
  };
  const pFrom = shiftMonth(from, -1), pTo = shiftMonth(to, -1);
  const cur = useMemo(() => metrics(from, to), [from, to, allInv, allPay, pInvoices]);
  const prev = useMemo(() => metrics(pFrom, pTo), [pFrom, pTo, allInv, allPay, pInvoices]);

  const periodInv = useMemo(() => salesIn(from, to).filter((i) => !status || (status === "lunas" ? invoiceSisa(i) <= 0 : invoiceSisa(i) > 0)), [allInv, from, to, status]);
  const openInv = useMemo(() => allInv.map((inv) => ({ inv, sisa: invoiceSisa(inv) })).filter((x) => x.sisa > 0), [allInv]);
  const totalSisa = sum(openInv, (x) => x.sisa);

  const delta = (c, p, goodUp = true) => {
    if (!p) return <span className="text-[11px]" style={{ color: COLOR.inkSoft }}>belum ada pembanding</span>;
    const pct = ((c - p) / Math.abs(p)) * 100;
    const up = pct >= 0, good = up === goodUp;
    const Icon = Math.abs(pct) < 0.5 ? Minus : up ? TrendingUp : TrendingDown;
    return <span className="text-[11px] inline-flex items-center gap-1 font-medium" style={{ color: Math.abs(pct) < 0.5 ? COLOR.inkSoft : good ? COLOR.good : COLOR.danger }}>
      <Icon size={12} /> {up ? "+" : ""}{Math.round(pct)}% vs {fmtDate(pFrom).slice(0, 6)}–{fmtDate(pTo).slice(0, 6)}</span>;
  };
  const Kpi = ({ label, value, color, sub, big }) => (
    <Card colorConfig={COLOR} className="!p-3">
      <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{label}</div>
      <div className={`${big ? "text-xl" : "text-lg"} font-extrabold tabular-nums whitespace-nowrap`} style={{ color: color || COLOR.ink }}>{value}</div>
      <div className="mt-0.5 min-h-[16px]">{sub}</div>
    </Card>
  );

  // ---------- 6 bulan terakhir (mengikuti filter customer & pajak, bukan tanggal) ----------
  const months = useMemo(() => {
    const out = [];
    const base = ymOf(to);
    for (let k = 5; k >= 0; k--) out.push(ymOf(shiftMonth(`${base}-01`, -k)));
    return out.map((ym) => {
      const inv = allInv.filter((i) => ymOf(i.date) === ym);
      const pays = allPay.filter((p) => ymOf(p.date) === ym);
      return { ym, count: inv.length, sales: sum(inv, (i) => invoiceTotal(i)), cash: sum(pays, (p) => num(p.amount)), trx: pays.length,
        purchase: sum((pInvoices || []).filter((p) => ymOf(p.date) === ym && taxOk(p.taxType) && !custId), (p) => pInvoiceTotal(p)) };
    });
  }, [allInv, allPay, pInvoices, to, tax, custId]);
  const maxBar = Math.max(1, ...months.map((m) => Math.max(m.sales, m.cash)));

  // ---------- Umur piutang ----------
  const umur = (d) => Math.max(0, Math.floor((new Date(today) - new Date(d)) / 86400000));
  const buckets = useMemo(() => {
    const b = [{ l: "0–30 hari", v: 0, n: 0, c: COLOR.good }, { l: "31–60 hari", v: 0, n: 0, c: COLOR.warn }, { l: "61–90 hari", v: 0, n: 0, c: "#EA580C" }, { l: "> 90 hari", v: 0, n: 0, c: COLOR.danger }];
    openInv.forEach(({ inv, sisa }) => { const u = umur(inv.date); const i = u <= 30 ? 0 : u <= 60 ? 1 : u <= 90 ? 2 : 3; b[i].v += sisa; b[i].n += 1; });
    return b;
  }, [openInv, COLOR]);
  const topCust = useMemo(() => {
    const m = new Map();
    openInv.forEach(({ inv, sisa }) => { const id = custOf(inv); const r = m.get(id) || { name: custName(inv), v: 0, n: 0, oldest: inv.date }; r.v += sisa; r.n += 1; if (inv.date < r.oldest) r.oldest = inv.date; m.set(id, r); });
    return [...m.values()].sort((a, b) => b.v - a.v).slice(0, 10);
  }, [openInv]);

  // ---------- Pembayaran ----------
  const payRange = allPay.filter((p) => inRange(p.date, from, to));
  const byMethod = useMemo(() => {
    const m = new Map();
    payRange.forEach((p) => { const k = p.method || "Lainnya"; const r = m.get(k) || { k, v: 0, n: 0 }; r.v += num(p.amount); r.n += 1; m.set(k, r); });
    return [...m.values()].sort((a, b) => b.v - a.v);
  }, [payRange]);
  const potTotal = sum(payRange, (p) => settledAmount(p) - num(p.amount));

  // ---------- Stok ----------
  const dleft = (d) => Math.floor((new Date(d) - new Date(today)) / 86400000);
  const live = (batches || []).filter((b) => num(b.qty) > 0 && (products || []).some((p) => p.id === b.productId));
  const pname = (id) => (products || []).find((p) => p.id === id)?.name || "-";
  const expired = live.filter((b) => b.expiryDate && dleft(b.expiryDate) < 0);
  const near = live.filter((b) => b.expiryDate && dleft(b.expiryDate) >= 0 && dleft(b.expiryDate) <= 90).sort((a, b) => a.expiryDate.localeCompare(b.expiryDate));
  const lowStock = Object.values(stockByProduct || {}).filter((s) => s.qty < (s.product.minStock || 0));
  const valOf = (arr) => sum(arr, (b) => num(b.qty) * num(b.costPrice));

  // ---------- Kualitas data ----------
  const checks = useMemo(() => {
    const lain = (expenses || []).filter((e) => e.category === "Lainnya");
    const noDate = (invoices || []).filter((i) => !i.date);
    const noExp = live.filter((b) => !b.expiryDate);
    const noBatchNo = live.filter((b) => !b.batchNo);
    const noCost = live.filter((b) => !num(b.costPrice));
    const noCust = (invoices || []).filter((i) => !custOf(i));
    const over = (invoices || []).filter((i) => invoiceSisa(i) < 0);
    const noAcc = (paymentsIn || []).filter((p) => p.type !== "DP" && !p.accountId && p.method !== "Tunai");
    // Jejak asal batch: PO, BPB (penerimaan), faktur pembelian, supplier
    const srcOf = (b) => {
      if (b.sourceType === "opname_awal") return "Opname awal (tanpa dokumen pembelian)";
      const po = (pos || []).find((x) => x.id === b.poId);
      const bpb = (pReceipts || []).find((x) => x.id === b.qaDocId);
      const fb = (pInvoices || []).find((x) => x.id === b.qaDocId) || (b.poId ? (pInvoices || []).find((x) => x.poId === b.poId) : null);
      const sup = findName(suppliers, b.supplierId);
      return [po && `PO ${po.poNumber}`, bpb && `BPB ${bpb.noBPB}`, fb && `Faktur beli ${fb.noFaktur}`, sup && `Supplier ${sup}`].filter(Boolean).join(" · ") || "Pembelian (dokumen tidak ditemukan)";
    };
    const bRow = (b) => ({ a: `${pname(b.productId)} · batch ${b.batchNo || "-"}`, b: `${num(b.qty)} unit · ED ${b.expiryDate ? fmtDate(b.expiryDate) : "-"}`, c: `Asal: ${srcOf(b)}${b.receivedDate ? ` · diterima ${fmtDate(b.receivedDate)}` : ""}` });
    const iRow = (i) => ({ a: `${i.noFaktur || i.id}`, b: `${i.date ? fmtDate(i.date) : "tanpa tanggal"} · ${custName(i)}` });
    return [
      { t: "Biaya operasional berkategori \"Lainnya\"", n: lain.length, hint: "Pindahkan ke kategori yang sesuai lewat tombol Edit agar Laba Rugi lebih rinci.", where: "Keuangan > Biaya Operasional", go: "finance", rows: lain.map((e) => ({ a: `${e.date ? fmtDate(e.date) : "-"} · ${fmtIDR(num(e.amount))}`, b: e.description || e.note || e.name || "-" })) },
      { t: "Faktur penjualan tanpa tanggal", n: noDate.length, hint: "Faktur tanpa tanggal tidak masuk jurnal.", where: "Penjualan > Faktur", go: "sales", rows: noDate.map(iRow) },
      { t: "Faktur tanpa pelanggan", n: noCust.length, hint: "Lengkapi data pelanggan di faktur.", where: "Penjualan > Faktur", go: "sales", rows: noCust.map(iRow) },
      { t: "Faktur dengan sisa tagihan minus (kelebihan bayar)", n: over.length, hint: "Cek apakah ada pembayaran ganda.", where: "Keuangan > Riwayat Pembayaran", go: "keuangan", rows: over.map((i) => ({ ...iRow(i), b: `${iRow(i).b} · kelebihan ${fmtIDR(-invoiceSisa(i))}` })) },
      { t: "Batch stok tanpa tanggal kedaluwarsa", n: noExp.length, hint: "Batch tanpa ED tidak bisa diurutkan FEFO dengan benar.", where: "Stok & Batch", go: "stock", rows: noExp.map(bRow) },
      { t: "Batch stok tanpa nomor batch", n: noBatchNo.length, hint: "Penting untuk penelusuran CDOB.", where: "Stok & Batch", go: "stock", rows: noBatchNo.map(bRow) },
      { t: "Batch stok tanpa harga pokok", n: noCost.length, hint: "HPP dan nilai persediaan jadi nol untuk batch ini. Isi lewat ikon pensil (Edit) di batch tersebut pada menu Stok & Batch.", where: "Stok & Batch > ikon pensil di batch", go: "stock", goAlt: ["purchases", "Pembelian (cek harga di PO/faktur)"], rows: noCost.map(bRow) },
      { t: "Pembayaran non-tunai tanpa rekening tujuan dipilih", n: noAcc.length, hint: "Masuk otomatis ke rekening sesuai jenis pajak; tidak masalah jika memang sesuai.", where: "Keuangan > Riwayat Pembayaran", go: "keuangan", rows: noAcc.map((p) => ({ a: `${p.date ? fmtDate(p.date) : "-"} · ${fmtIDR(num(p.amount))}`, b: `${invById.get(p.invoiceId)?.noFaktur || "-"} · ${p.method || "-"}` })) },
    ];
  }, [expenses, invoices, paymentsIn, batches, products, sos]);
  const [openCheck, setOpenCheck] = useState("");
  const issueCount = checks.filter((c) => c.n > 0 && !c.t.startsWith("Pembayaran non-tunai")).length;

  const TABS = [["ringkasan", "Ringkasan"], ["piutang", "Piutang"], ["pembayaran", "Pembayaran"], ["stok", "Stok & Kedaluwarsa"], ["data", `Kualitas Data${issueCount ? ` (${issueCount})` : ""}`]];
  const th = "px-4 py-2 font-medium text-xs uppercase tracking-wide";
  const td = "px-4 py-2 text-sm tabular-nums whitespace-nowrap";
  const pctStr = (a, b) => (b > 0 ? `${((a / b) * 100).toFixed(1).replace(".", ",")}%` : "-");

  const totalTagihan = sum(periodInv, (i) => invoiceTotal(i));
  const terbayar = sum(periodInv, (i) => Math.max(0, invoiceTotal(i) - invoiceReturnedAmount(i.id) - invoiceSisa(i)));
  const sisaPeriode = sum(periodInv, (i) => Math.max(0, invoiceSisa(i)));
  const lunasN = periodInv.filter((i) => invoiceSisa(i) <= 0).length;
  const retur = sum(periodInv, (i) => invoiceReturnedAmount(i.id));

  return (
    <div>
      <Eyebrow>Laporan & Kontrol</Eyebrow>
      <h2 className="text-xl font-semibold mb-4" style={{ color: COLOR.ink }}>Dashboard Manager</h2>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
        <Kpi label={`Penjualan (${fmtDate(from).slice(0, 6)}–${fmtDate(to).slice(0, 6)})`} value={`Rp ${short(cur.sales)}`} color={COLOR.ink} sub={delta(cur.sales, prev.sales)} big />
        <Kpi label="Kas masuk (pembayaran pelanggan)" value={`Rp ${short(cur.cash)}`} color={COLOR.good} sub={delta(cur.cash, prev.cash)} big />
        <Kpi label="Pembelian (faktur supplier)" value={custId ? "-" : `Rp ${short(cur.purchase)}`} color={COLOR.ink} sub={custId ? <span className="text-[11px]" style={{ color: COLOR.inkSoft }}>tidak berlaku untuk filter customer</span> : delta(cur.purchase, prev.purchase, false)} big />
        <Kpi label="Sisa piutang (seluruh faktur)" value={`Rp ${short(totalSisa)}`} color={COLOR.warn} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{openInv.length} faktur belum lunas</span>} big />
      </div>

      <Card colorConfig={COLOR} className="mb-4 !p-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
          <Field label="Dari" colorConfig={COLOR}><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Sampai" colorConfig={COLOR}><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Customer" colorConfig={COLOR}>
            <Select value={custId} onChange={(e) => setCustId(e.target.value)} colorConfig={COLOR}>
              <option value="">Semua</option>
              {[...(customers || [])].sort((a, b) => String(a.name).localeCompare(String(b.name))).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Jenis pajak faktur" colorConfig={COLOR}>
            <Select value={tax} onChange={(e) => setTax(e.target.value)} colorConfig={COLOR}><option value="">Semua</option><option value="ppn">PPN</option><option value="nonppn">Non-PPN</option></Select>
          </Field>
          <Field label="Status bayar" colorConfig={COLOR}>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} colorConfig={COLOR}><option value="">Semua</option><option value="lunas">Lunas</option><option value="belum">Belum lunas</option></Select>
          </Field>
        </div>
        <p className="text-[11px]" style={{ color: COLOR.inkSoft }}>Menampilkan {periodInv.length} faktur pada periode. Pembanding kartu: {fmtDate(pFrom)} – {fmtDate(pTo)}. Status bayar hanya memengaruhi tab Ringkasan.</p>
      </Card>

      <div className="flex gap-1 mb-4 flex-wrap">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer border"
            style={{ borderColor: COLOR.border, background: tab === id ? COLOR.primary : "transparent", color: tab === id ? "#fff" : COLOR.ink }}>{label}</button>
        ))}
      </div>

      {tab === "ringkasan" && (
        <div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-3">
            <Kpi label="Faktur pada periode" value={periodInv.length} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{new Set(periodInv.map(custOf)).size} pelanggan</span>} />
            <Kpi label="Total tagihan" value={`Rp ${short(totalTagihan)}`} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{fmtIDR(totalTagihan)}</span>} />
            <Kpi label="Terbayar" value={`Rp ${short(terbayar)}`} color={COLOR.good} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{pctStr(terbayar, totalTagihan)} dari tagihan</span>} />
            <Kpi label="Sisa tagihan" value={`Rp ${short(sisaPeriode)}`} color={COLOR.warn} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{fmtIDR(sisaPeriode)}</span>} />
            <Kpi label="Faktur lunas" value={`${lunasN} / ${periodInv.length}`} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{pctStr(lunasN, periodInv.length)} lunas</span>} />
            <Kpi label="Rata-rata per faktur" value={periodInv.length ? `Rp ${short(totalTagihan / periodInv.length)}` : "-"} />
            <Kpi label="Retur penjualan" value={`Rp ${short(retur)}`} color={retur > 0 ? COLOR.danger : COLOR.ink} />
            <Kpi label="Biaya operasional" value={`Rp ${short(sum((expenses || []).filter((e) => inRange(e.date, from, to)), (e) => num(e.amount)))}`} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>pada periode</span>} />
          </div>

          <Card colorConfig={COLOR} className="mb-4">
            <div className="text-sm font-semibold" style={{ color: COLOR.ink }}>Tren bulanan</div>
            <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>Penjualan = faktur menurut bulan faktur. Kas masuk = pembayaran menurut bulan diterima. Mengikuti filter customer dan pajak.</p>
            <div className="flex items-end gap-2 sm:gap-4 h-44">
              {months.map((m) => (
                <div key={m.ym} className="flex-1 flex flex-col items-center justify-end h-full min-w-0">
                  <div className="flex items-end gap-1 w-full justify-center flex-1">
                    <div title={`Penjualan ${fmtIDR(m.sales)}`} className="w-1/3 max-w-[28px] rounded-t" style={{ height: `${(m.sales / maxBar) * 100}%`, minHeight: m.sales ? 3 : 0, background: "#3B82F6" }} />
                    <div title={`Kas masuk ${fmtIDR(m.cash)}`} className="w-1/3 max-w-[28px] rounded-t" style={{ height: `${(m.cash / maxBar) * 100}%`, minHeight: m.cash ? 3 : 0, background: "#10B981" }} />
                  </div>
                  <div className="text-[10px] mt-1 tabular-nums" style={{ color: COLOR.inkSoft }}>{short(m.sales)} · {short(m.cash)}</div>
                  <div className="text-[11px] font-medium" style={{ color: COLOR.ink }}>{ymLabel(m.ym).replace(" 20", " '")}</div>
                </div>
              ))}
            </div>
            <div className="flex gap-4 mt-2 text-[11px]" style={{ color: COLOR.inkSoft }}>
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: "#3B82F6" }} />Penjualan</span>
              <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: "#10B981" }} />Kas masuk</span>
            </div>
          </Card>

          <ResponsiveTable minWidth={640} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>{["Bulan", "Faktur", "Penjualan", "Transaksi bayar", "Kas masuk", "Pembelian"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
            <tbody>
              {[...months].reverse().map((m) => (
                <tr key={m.ym} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2 text-sm whitespace-nowrap" style={{ color: COLOR.ink }}>{ymLabel(m.ym)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{m.count}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{fmtIDR(m.sales)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{m.trx}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.good }}>{fmtIDR(m.cash)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{custId ? "-" : fmtIDR(m.purchase)}</td>
                </tr>
              ))}
              <tr style={{ borderTop: `2px solid ${COLOR.border}`, background: COLOR.primarySoft + "88" }}>
                <td className="px-4 py-2 text-sm font-semibold" style={{ color: COLOR.ink }}>Total 6 bulan</td>
                <td className={`${td} text-right font-semibold`} style={{ color: COLOR.ink }}>{sum(months, (m) => m.count)}</td>
                <td className={`${td} text-right font-semibold`} style={{ color: COLOR.ink }}>{fmtIDR(sum(months, (m) => m.sales))}</td>
                <td className={`${td} text-right font-semibold`} style={{ color: COLOR.ink }}>{sum(months, (m) => m.trx)}</td>
                <td className={`${td} text-right font-semibold`} style={{ color: COLOR.good }}>{fmtIDR(sum(months, (m) => m.cash))}</td>
                <td className={`${td} text-right font-semibold`} style={{ color: COLOR.ink }}>{custId ? "-" : fmtIDR(sum(months, (m) => m.purchase))}</td>
              </tr>
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {tab === "piutang" && (
        <div>
          <Card colorConfig={COLOR} className="mb-4">
            <div className="text-sm font-semibold mb-1" style={{ color: COLOR.ink }}>Umur piutang</div>
            <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>Dihitung dari tanggal faktur sampai hari ini, mengikuti filter customer dan pajak.</p>
            {totalSisa > 0 ? (
              <div className="flex h-5 rounded overflow-hidden mb-3" role="img" aria-label="Komposisi umur piutang">
                {buckets.map((b) => b.v > 0 && <div key={b.l} title={`${b.l}: ${fmtIDR(b.v)}`} style={{ width: `${(b.v / totalSisa) * 100}%`, background: b.c }} />)}
              </div>
            ) : <div className="text-sm mb-3" style={{ color: COLOR.inkSoft }}>Tidak ada piutang berjalan.</div>}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
              {buckets.map((b) => (
                <div key={b.l} className="rounded-lg p-3 border" style={{ borderColor: COLOR.border }}>
                  <div className="text-[11px] flex items-center gap-1.5" style={{ color: COLOR.inkSoft }}><i className="w-2.5 h-2.5 rounded-sm inline-block" style={{ background: b.c }} />{b.l}</div>
                  <div className="text-lg font-extrabold tabular-nums" style={{ color: COLOR.ink }}>Rp {short(b.v)}</div>
                  <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{b.n} faktur · {pctStr(b.v, totalSisa)}</div>
                </div>
              ))}
            </div>
          </Card>
          <div className="text-xs font-semibold mb-1" style={{ color: COLOR.inkSoft }}>10 customer dengan piutang terbesar</div>
          <ResponsiveTable minWidth={560} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>{["Customer", "Faktur", "Faktur tertua", "Sisa piutang", "% dari total"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
            <tbody>
              {topCust.map((r) => (
                <tr key={r.name} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{r.name}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{r.n}</td>
                  <td className={`${td} text-right`} style={{ color: umur(r.oldest) > 60 ? COLOR.danger : COLOR.ink }}>{fmtDate(r.oldest)} ({umur(r.oldest)} hr)</td>
                  <td className={`${td} text-right font-semibold`} style={{ color: COLOR.warn }}>{fmtIDR(r.v)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.inkSoft }}>{pctStr(r.v, totalSisa)}</td>
                </tr>
              ))}
              {topCust.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada piutang.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {tab === "pembayaran" && (
        <div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Kpi label="Kas masuk pada periode" value={`Rp ${short(cur.cash)}`} color={COLOR.good} sub={delta(cur.cash, prev.cash)} />
            <Kpi label="Jumlah transaksi" value={payRange.length} />
            <Kpi label="Rata-rata per transaksi" value={payRange.length ? `Rp ${short(cur.cash / payRange.length)}` : "-"} />
            <Kpi label="Potongan pelanggan (PPN/PPh/admin)" value={`Rp ${short(potTotal)}`} color={COLOR.warn} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>mengurangi piutang tanpa uang masuk</span>} />
          </div>
          <ResponsiveTable minWidth={480} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>{["Metode", "Transaksi", "Jumlah", "% dari kas masuk"].map((h, i) => <th key={h} className={`${th} ${i ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
            <tbody>
              {byMethod.map((r) => (
                <tr key={r.k} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{r.k}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{r.n}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.good }}>{fmtIDR(r.v)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.inkSoft }}>{pctStr(r.v, cur.cash)}</td>
                </tr>
              ))}
              {byMethod.length === 0 && <tr><td colSpan={4} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Belum ada pembayaran pada periode ini.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {tab === "stok" && (
        <div>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
            <Kpi label="Nilai persediaan" value={`Rp ${short(valOf(live))}`} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>{live.length} batch aktif</span>} />
            <Kpi label="Sudah kedaluwarsa" value={expired.length} color={expired.length ? COLOR.danger : COLOR.good} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>nilai Rp {short(valOf(expired))}</span>} />
            <Kpi label="Kedaluwarsa ≤ 90 hari" value={near.length} color={near.length ? COLOR.warn : COLOR.good} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>nilai Rp {short(valOf(near))}</span>} />
            <Kpi label="Di bawah stok minimum" value={lowStock.length} color={lowStock.length ? COLOR.warn : COLOR.good} sub={<span className="text-[11px]" style={{ color: COLOR.inkSoft }}>produk</span>} />
          </div>
          <div className="text-xs font-semibold mb-1" style={{ color: COLOR.inkSoft }}>Batch paling dekat kedaluwarsa</div>
          <ResponsiveTable minWidth={560} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>{["Produk", "No. batch", "ED", "Sisa hari", "Qty", "Nilai"].map((h, i) => <th key={h} className={`${th} ${i > 2 ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
            <tbody>
              {[...expired.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate)), ...near].slice(0, 15).map((b) => (
                <tr key={b.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{pname(b.productId)}</td>
                  <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{b.batchNo || "-"}</td>
                  <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{fmtDate(b.expiryDate)}</td>
                  <td className={`${td} text-right`}><Badge tone={dleft(b.expiryDate) < 0 ? "danger" : "warn"} colorConfig={COLOR}>{dleft(b.expiryDate) < 0 ? `lewat ${-dleft(b.expiryDate)} hr` : `${dleft(b.expiryDate)} hr`}</Badge></td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{num(b.qty)}</td>
                  <td className={`${td} text-right`} style={{ color: COLOR.ink }}>{fmtIDR(num(b.qty) * num(b.costPrice))}</td>
                </tr>
              ))}
              {expired.length + near.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada batch yang mendekati kedaluwarsa.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {tab === "data" && (
        <Card colorConfig={COLOR}>
          <div className="text-sm font-semibold mb-1" style={{ color: COLOR.ink }}>Kualitas data</div>
          <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>Pemeriksaan otomatis atas seluruh data, tidak terpengaruh filter di atas.</p>
          {checks.map((c) => (
            <React.Fragment key={c.t}>
            <div className="flex items-start justify-between gap-3 py-2 border-t" style={{ borderColor: COLOR.border }}>
              <div className="min-w-0">
                <div className="text-sm" style={{ color: COLOR.ink }}>{c.t}</div>
                {c.n > 0 && <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{c.hint}</div>}
              </div>
              {c.n === 0 ? <Badge tone="good" colorConfig={COLOR}>aman</Badge> : (
                <button onClick={() => setOpenCheck(openCheck === c.t ? "" : c.t)} className="cursor-pointer shrink-0" aria-expanded={openCheck === c.t} title="Klik untuk lihat daftar">
                  <Badge tone="warn" colorConfig={COLOR}>{c.n} data {openCheck === c.t ? "▴" : "▾"}</Badge>
                </button>
              )}
            </div>
            {openCheck === c.t && c.n > 0 && (
              <div className="mb-2 ml-2 pl-3 border-l-2" style={{ borderColor: COLOR.border }}>
                <div className="text-[11px] mb-1 flex flex-wrap items-center gap-x-3 gap-y-1" style={{ color: COLOR.inkSoft }}>
                  <span>Perbaiki di: <b>{c.where}</b></span>
                  {onNavigate && c.go && <button className="underline cursor-pointer" style={{ color: COLOR.accent }} onClick={() => onNavigate(c.go)}>Buka menunya →</button>}
                  {onNavigate && c.goAlt && <button className="underline cursor-pointer" style={{ color: COLOR.accent }} onClick={() => onNavigate(c.goAlt[0])}>{c.goAlt[1]} →</button>}
                </div>
                {c.rows.slice(0, 50).map((r, k) => (
                  <div key={k} className="text-xs py-1 border-t" style={{ borderColor: COLOR.border, color: COLOR.ink }}>
                    <div className="flex justify-between gap-3"><span className="min-w-0">{r.a}</span><span className="text-right" style={{ color: COLOR.inkSoft }}>{r.b}</span></div>
                    {r.c && <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{r.c}</div>}
                  </div>
                ))}
                {c.rows.length > 50 && <div className="text-[11px] pt-1" style={{ color: COLOR.inkSoft }}>…dan {c.rows.length - 50} lainnya</div>}
              </div>
            )}
            </React.Fragment>
          ))}
        </Card>
      )}
    </div>
  );
}
