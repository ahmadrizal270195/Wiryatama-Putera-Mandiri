import React, { useState, useMemo } from "react";
import { Wallet, CreditCard, Receipt, PiggyBank, Plus, Calendar, Filter, Search, X } from "lucide-react";
import { Eyebrow, Card, Badge, Button, Modal, Field, TextInput, Select, ResponsiveTable } from "../components/UIComponents";
import { isCleared, blockedReason } from "../qa";
import { computeBill, sisaTagihan } from "../billing";
import { invoiceSoIds, invoiceHasSO } from "../invoiceLinks";
import { startOfMonthISO, startOfLastMonthISO, endOfLastMonthISO } from "../dateUtils";
import { POTONGAN_KINDS, potonganTotal, settledAmount, suggestTaxPotongan, cleanPotongan, isTaxCollector, potonganLabel, lainBase, belowCollectionThreshold } from "../paymentDeductions";
import CollectionList from "./CollectionList";
import ArRecap from "./ArRecap";
import PelunasanReport from "./PelunasanReport";
import { EXPENSE_CATEGORIES, resolveCashAccount } from "../accounting/coa";
import { useCashAccounts } from "../accounting/useCashAccounts";
import { usePaymentDialog, PAYMENT_METHODS } from "../components/PaymentDialog";




// Helper lokal kalkulasi diskon item jika belum di-import
function getItemDiscountAmount(qty, unitPrice, discType, discVal) {
  const gross = (Number(qty) || 0) * (Number(unitPrice) || 0);
  const val = Number(discVal || 0);
  if (discType === "amount") return Math.min(gross, val);
  return gross * (Math.min(100, val) / 100);
}

// Kotak cari kecil untuk tab Piutang & Hutang
function SearchBar({ value, onChange, placeholder, shown, total, COLOR }) {
  return (
    <div className="flex flex-col sm:flex-row sm:items-center gap-2 mb-3">
      <div className="relative flex-1">
        <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" style={{ color: COLOR.inkSoft }} />
        <TextInput value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="pl-9 pr-8" colorConfig={COLOR} />
        {value && (
          <button type="button" onClick={() => onChange("")} className="absolute right-2.5 top-1/2 -translate-y-1/2 cursor-pointer" title="Hapus pencarian">
            <X size={15} style={{ color: COLOR.inkSoft }} />
          </button>
        )}
      </div>
      <div className="text-xs shrink-0" style={{ color: COLOR.inkSoft }}>
        {value ? `${shown} dari ${total} faktur` : `${total} faktur`}
      </div>
    </div>
  );
}

export default function FinanceView(props) {
  const {
    pos, sos, suppliers, customers, batches, invoices, pInvoices, pReturns, returns, paymentsOut, paymentsIn, expenses,
    findName, notify, savePaymentsOut, savePaymentsIn, saveExpenses, saveCustomers,
    arOutstanding, apOutstanding, cashInMonth, cashOutMonth, grossProfitMonth, expensesMonth,
    invoiceTotal, soDPAmount, invoiceDPAmount, invoicePaidAmount, invoiceReturnedAmount, invoiceSisa,
    pInvoiceTotal, pInvoicePaidAmount, pInvoiceReturnedAmount, pInvoiceSisa,
    colorConfig, uid, todayISO, fmtDate, fmtIDR, calcTax, disposals, invoiceProfit, companyName, reportPrintStyle
  } = props;

  const COLOR = colorConfig || {};

  const [subTab, setSubTab] = useState("ar");
  const [arView, setArView] = useState("list"); // Piutang: "list" = daftar piutang, "rekap" = rekap per customer (cetak), "tagihan" = daftar tagihan untuk sales
  const [histView, setHistView] = useState("in"); // Riwayat Pembayaran: "in" = penerimaan dari pelanggan, "out" = pembayaran ke supplier
  const [histMode, setHistMode] = useState("pay"); // tampilan di dalamnya: "pay" = per pembayaran, "lunas" = per faktur lunas, "potongan" = rekap potongan pajak (hanya pelanggan)

  // --- STATE FILTER PERIODE TANGGAL ---
  const [startDate, setStartDate] = useState(() => startOfMonthISO());
  const [endDate, setEndDate] = useState(todayISO());

  // Helper filter tanggal
  const inDateRange = (dateStr) => {
    if (!dateStr) return false;
    const target = String(dateStr).slice(0, 10);
    return target >= startDate && target <= endDate;
  };

  // Preset Filter Tanggal Cepat
  const setPresetPeriod = (preset) => {
    if (preset === "thisMonth") {
      setStartDate(startOfMonthISO());
      setEndDate(todayISO());
    } else if (preset === "lastMonth") {
      setStartDate(startOfLastMonthISO());
      setEndDate(endOfLastMonthISO());
    } else if (preset === "all") {
      setStartDate("2020-01-01");
      setEndDate(todayISO());
    }
  };

  const [expModal, setExpModal] = useState(false);
  // Sumber dana biaya: daftar Kas & Bank dari pengaturan akuntansi (bawaan: Kas, Bank Rekening PT, Bank Rekening Owner)
  const cashAccts = useCashAccounts();
  const defaultExpAcct = () => (cashAccts.find((c) => c.kind === "bank" && c.group === "ppn") || cashAccts.find((c) => c.kind === "bank") || cashAccts[0])?.id || "";
  const acctName = (id) => (cashAccts.find((c) => c.id === (id || defaultExpAcct())) || {}).name || "-";
  const emptyExp = () => ({ category: EXPENSE_CATEGORIES[0], amount: "", date: todayISO(), note: "", accountId: defaultExpAcct() });
  const [expForm, setExpForm] = useState({ category: EXPENSE_CATEGORIES[0], amount: "", date: todayISO(), note: "", accountId: "" });
  const [editingExpId, setEditingExpId] = useState(null);
  const [arSearch, setArSearch] = useState("");
  const [apSearch, setApSearch] = useState("");

  // Helper kalkulasi sisa piutang aman
  const getInvoiceSisa = (inv) => {
    if (typeof invoiceSisa === "function") return invoiceSisa(inv);
    const total = typeof invoiceTotal === "function" ? invoiceTotal(inv) : 0;
    const paid = typeof invoicePaidAmount === "function" ? invoicePaidAmount(inv.id) : 0;
    const ret = typeof invoiceReturnedAmount === "function" ? invoiceReturnedAmount(inv.id) : 0;
    const dp = typeof invoiceDPAmount === "function" ? invoiceDPAmount(inv) : (typeof soDPAmount === "function" ? soDPAmount(invoiceSoIds(inv)) : 0);
    return sisaTagihan(total - paid - ret - dp);
  };

  // HELPER KALKULASI TOTAL TAGIHAN AKURAT DI FINANCE
  const getPInvoiceTotal = (inv) => {
    if (!inv || !inv.items) return 0;
    const rawSubtotal = (inv.items || []).reduce((sum, it) => {
      const gross = (Number(it.qty) || 0) * (Number(it.unitPrice) || 0);
      const discAmt = getItemDiscountAmount(it.qty, it.unitPrice, it.discountType, it.discountPercent);
      return sum + Math.max(0, gross - discAmt);
    }, 0);

    const effHeaderPct = inv.discountType === "amount" 
      ? (rawSubtotal > 0 ? (Math.min(rawSubtotal, Number(inv.discountPercent || 0)) / rawSubtotal) * 100 : 0)
      : Number(inv.discountPercent || 0);

    // Pakai rumus tagihan bersama (diskon nota, fee, ongkir) supaya sama dengan form & cetakan.
    return computeBill(inv).total;
  };

  // HELPER KALKULASI SISA HUTANG AKURAT DI FINANCE
  const getPInvoiceSisa = (inv) => {
    const total = getPInvoiceTotal(inv);
    const paid = typeof pInvoicePaidAmount === "function" ? pInvoicePaidAmount(inv.id) : 0;
    const ret = typeof pInvoiceReturnedAmount === "function" ? pInvoiceReturnedAmount(inv.id) : 0;
    return sisaTagihan(total - paid - ret);
  };


  // Form catat pembayaran (dipakai juga di daftar faktur penjualan & pembelian)
  const { openPay, openEditPay, dialog: payDialog, setPayModal, invoiceCustomer } = usePaymentDialog({
    invoices, pInvoices, sos, customers, paymentsIn, paymentsOut, savePaymentsIn, savePaymentsOut,
    invoiceReturnedAmount, getInvoiceSisa, getPInvoiceSisa, notify, uid, todayISO, fmtIDR, colorConfig: COLOR,
  });

  async function deletePaymentIn(id) {
    await savePaymentsIn((paymentsIn || []).filter((p) => p.id !== id));
    notify("Pembayaran masuk dihapus");
  }

  async function deletePaymentOut(id) {
    await savePaymentsOut((paymentsOut || []).filter((p) => p.id !== id));
    notify("Pembayaran keluar dihapus");
  }

  function openNewExp() {
    setEditingExpId(null);
    setExpForm(emptyExp());
    setExpModal(true);
  }

  function openEditExp(e) {
    setEditingExpId(e.id);
    setExpForm({ category: e.category || EXPENSE_CATEGORIES[0], amount: e.amount, date: e.date || todayISO(), note: e.note || "", accountId: e.accountId || defaultExpAcct() });
    setExpModal(true);
  }

  function closeExpModal() {
    setExpModal(false);
    setEditingExpId(null);
    setExpForm(emptyExp());
  }

  async function submitExpense() {
    if (!expForm.amount || Number(expForm.amount) <= 0) return notify("Jumlah biaya harus lebih dari 0", "danger");
    if (!expForm.date) return notify("Tanggal pengeluaran wajib diisi", "danger");
    if (editingExpId) {
      await saveExpenses((expenses || []).map((e) => (e.id === editingExpId ? { ...e, ...expForm, amount: Number(expForm.amount) } : e)));
      notify("Biaya operasional diperbarui");
    } else {
      await saveExpenses([...(expenses || []), { id: uid(), ...expForm, amount: Number(expForm.amount) }]);
      notify("Biaya operasional dicatat");
    }
    closeExpModal();
  }

  async function removeExpense(id) {
    await saveExpenses((expenses || []).filter((e) => e.id !== id));
    notify("Biaya dihapus");
  }

  // --- FILTERED DATA SELECTIONS ---
  const invoiceARList = (invoices || []).map((inv) => ({ inv, total: invoiceTotal ? invoiceTotal(inv) : 0, sisa: getInvoiceSisa(inv) })).filter((x) => x.sisa > 0);
  const dpOnlySOList = (sos || []).filter((so) => !(invoices || []).some((inv) => invoiceHasSO(inv, so.id)) && ((soDPAmount ? soDPAmount(so.id) : 0) > 0));
  
  // UPDATE MAPPING AP LIST: MENGGUNAKAN GETPINVOICETOTAL
  const pInvoiceAPList = (pInvoices || []).map((inv) => ({ 
    inv, 
    total: getPInvoiceTotal(inv), 
    sisa: getPInvoiceSisa(inv) 
  })).filter((x) => x.sisa > 0);

  // Pencarian Piutang & Hutang (no. faktur, no. SO, nama pelanggan/supplier, tanggal, nominal)
  const matchQ = (q, parts) => !q.trim() || parts.join(" ").toLowerCase().includes(q.trim().toLowerCase());
  const arCustName = (inv) => {
    const so = (sos || []).find((x) => x.id === inv.soId);
    return inv.isDirect ? findName(customers, inv.customerId) : (so ? findName(customers, so.customerId) : "-");
  };
  const arShown = invoiceARList.filter(({ inv, sisa }) => {
    const so = (sos || []).find((x) => x.id === inv.soId);
    return matchQ(arSearch, [inv.noFaktur, arCustName(inv), so?.soNumber, fmtDate(inv.date), inv.date, sisa, fmtIDR(sisa)]);
  });
  const dpShown = dpOnlySOList.filter((so) => matchQ(arSearch, [so.soNumber, findName(customers, so.customerId), fmtDate(so.date), so.date]));
  // Umur faktur (hari sejak tanggal faktur) & urutan: faktur terlama di atas
  const umurHari = (d) => Math.max(0, Math.floor((new Date(todayISO()) - new Date(d)) / 86400000));
  const byOldest = (a, b) => new Date(a.inv.date) - new Date(b.inv.date) || String(a.inv.noFaktur).localeCompare(String(b.inv.noFaktur));
  const apShown = pInvoiceAPList.filter(({ inv, sisa }) => {
    const po = (pos || []).find((x) => x.id === inv.poId);
    return matchQ(apSearch, [inv.noFaktur, findName(suppliers, inv.supplierId), po?.poNumber, fmtDate(inv.date), inv.date, sisa, fmtIDR(sisa)]);
  });

  const filteredPaymentsIn = useMemo(() => (paymentsIn || []).filter((p) => inDateRange(p.date)), [paymentsIn, startDate, endDate]);
  const filteredPaymentsOut = useMemo(() => (paymentsOut || []).filter((p) => inDateRange(p.date)), [paymentsOut, startDate, endDate]);
  const filteredExpenses = useMemo(() => (expenses || []).filter((e) => inDateRange(e.date)), [expenses, startDate, endDate]);

  const SUBNAV = [
    { id: "ar", label: `Piutang (${invoiceARList.length})` },
    { id: "ap", label: `Hutang (${pInvoiceAPList.length})` },
    { id: "history", label: `Riwayat Pembayaran (${filteredPaymentsIn.length + filteredPaymentsOut.length})` },
    { id: "expenses", label: `Biaya Operasional (${filteredExpenses.length})` },
  ];

  return (
    <div>
      <Eyebrow>Keuangan</Eyebrow>
      <h2 className="text-xl font-semibold mb-5" style={{ color: COLOR.ink }}>Finance</h2>

      {/* 4 CARD RINGKASAN ATAS */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        <Card colorConfig={COLOR}>
          <div className="flex items-center gap-1.5 text-xs mb-1" style={{ color: COLOR.inkSoft }}><Wallet size={13} /> Total Piutang Running</div>
          <div className="text-base sm:text-xl tabular-nums font-semibold break-words" style={{ color: COLOR.warn }}>{fmtIDR(arOutstanding)}</div>
        </Card>
        <Card colorConfig={COLOR}>
          <div className="flex items-center gap-1.5 text-xs mb-1" style={{ color: COLOR.inkSoft }}><CreditCard size={13} /> Total Hutang Running</div>
          <div className="text-base sm:text-xl tabular-nums font-semibold break-words" style={{ color: COLOR.danger }}>{fmtIDR(apOutstanding)}</div>
        </Card>
        <Card colorConfig={COLOR}>
          <div className="flex items-center gap-1.5 text-xs mb-1" style={{ color: COLOR.inkSoft }}><Receipt size={13} /> Beban Operasional Bulan Ini</div>
          <div className="text-base sm:text-xl tabular-nums font-semibold break-words" style={{ color: COLOR.ink }}>{fmtIDR(expensesMonth)}</div>
        </Card>
        <Card colorConfig={COLOR}>
          <div className="flex items-center gap-1.5 text-xs mb-1" style={{ color: COLOR.inkSoft }}><PiggyBank size={13} /> Laba Kotor (Margin) Bulan Ini</div>
          <div className="text-base sm:text-xl tabular-nums font-semibold break-words" style={{ color: grossProfitMonth >= 0 ? COLOR.good : COLOR.danger }}>{fmtIDR(grossProfitMonth)}</div>
        </Card>
      </div>

      {/* COMPONENT FILTER PERIODE TANGGAL */}
      {(subTab === "history" || subTab === "expenses") && (
        <Card className="mb-4 no-print !p-3">
          <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 flex-wrap w-full sm:w-auto">
              <div className="flex items-center gap-1 text-xs font-bold uppercase tracking-wider text-emerald-800 mr-1 w-full sm:w-auto">
                <Filter size={14} /> Filter Periode:
              </div>
              <div className="w-[9.5rem]"><TextInput type="date" value={startDate} onChange={(e) => setStartDate(e.target.value)} className="!py-1" colorConfig={COLOR} /></div>
              <span className="text-xs text-gray-400">s/d</span>
              <div className="w-[9.5rem]"><TextInput type="date" value={endDate} onChange={(e) => setEndDate(e.target.value)} className="!py-1" colorConfig={COLOR} /></div>
            </div>

            <div className="flex items-center gap-1.5 text-xs flex-wrap">
              <span className="text-gray-400 text-[11px]">Pilih Cepat:</span>
              <button onClick={() => setPresetPeriod("thisMonth")} className="px-2.5 py-1 rounded border bg-white hover:bg-gray-50 font-medium cursor-pointer" style={{ borderColor: COLOR.border, color: COLOR.primary }}>Bulan Ini</button>
              <button onClick={() => setPresetPeriod("lastMonth")} className="px-2.5 py-1 rounded border bg-white hover:bg-gray-50 font-medium cursor-pointer" style={{ borderColor: COLOR.border, color: COLOR.primary }}>Bulan Lalu</button>
              <button onClick={() => setPresetPeriod("all")} className="px-2.5 py-1 rounded border bg-white hover:bg-gray-50 font-medium cursor-pointer" style={{ borderColor: COLOR.border, color: COLOR.primary }}>Semua Periode</button>
            </div>
          </div>
        </Card>
      )}

      {/* SUBNAV TAB */}
      <div className="flex gap-1 mb-4 p-1 rounded-lg w-fit flex-wrap" style={{ background: COLOR.primarySoft }}>
        {SUBNAV.map((s) => (
          <button
            key={s.id}
            onClick={() => setSubTab(s.id)}
            className="px-3 py-1.5 rounded-md text-sm font-medium cursor-pointer"
            style={{ background: subTab === s.id ? COLOR.primary : "transparent", color: subTab === s.id ? "#fff" : COLOR.primary }}
          >
            {s.label}
          </button>
        ))}
      </div>

      {/* SUBTAB 1: PIUTANG (AR) */}
      {subTab === "ar" && (
        <div className="flex gap-1 mb-3 no-print">
          {[["list", `Daftar Piutang (${invoiceARList.length})`], ["rekap", "Rekap per Customer"], ["tagihan", "Daftar Tagihan (untuk Sales)"]].map(([id, label]) => (
            <button key={id} onClick={() => setArView(id)} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer border"
              style={{ borderColor: COLOR.border, background: arView === id ? COLOR.primary : "transparent", color: arView === id ? "#fff" : COLOR.ink }}>{label}</button>
          ))}
        </div>
      )}

      {subTab === "ar" && arView === "list" && (
        <div>
          <SearchBar value={arSearch} onChange={setArSearch} placeholder="Cari no. faktur, no. SO, nama pelanggan, tanggal, atau nominal..." shown={arShown.length} total={invoiceARList.length} COLOR={COLOR} />
          <ResponsiveTable minWidth={750} colorConfig={COLOR}>
            <thead>
              <tr style={{ background: COLOR.primarySoft }}>
                {["No. Faktur", "Pelanggan", "Total", "DP + Dibayar", "Sisa Piutang", "Tanggal Faktur", "Umur (hari)", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...arShown].sort(byOldest).map(({ inv, total, sisa }) => {
                const so = (sos || []).find((x) => x.id === inv.soId);
                const custName = inv.isDirect ? findName(customers, inv.customerId) : (so ? findName(customers, so.customerId) : "-");
                return (
                  <tr key={inv.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <td className="px-4 py-2.5 tabular-nums font-semibold" style={{ color: COLOR.ink }}>{inv.noFaktur}</td>
                    <td className="px-4 py-2.5" style={{ color: COLOR.ink }}>{custName}</td>
                    <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.inkSoft }}>{fmtIDR(total)}</td>
                    <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.good }}>{fmtIDR(total - sisa)}</td>
                    <td className="px-4 py-2.5 tabular-nums font-medium whitespace-nowrap" style={{ color: COLOR.warn }}>
                      {fmtIDR(sisa)}
                      {(() => {
                        const b = computeBill(inv);
                        const f = b.total > 0 ? sisa / b.total : 0; // rincian sisa dibagi sesuai komposisi tagihan
                        const rows = [["DPP", b.dpp * f], ["PPN", b.ppn * f], ["Ongkir", b.ongkir * f], ["Potongan", -b.fee * f]].filter(([, v]) => Math.abs(v) >= 1);
                        return rows.length > 1 ? (
                          <div className="text-[11px] font-normal mt-0.5" style={{ color: COLOR.inkSoft }}>
                            {rows.map(([l, v]) => <div key={l}>{l} {v < 0 ? "−" : ""}{fmtIDR(Math.abs(v))}</div>)}
                          </div>
                        ) : null;
                      })()}
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(inv.date)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-xs font-medium" style={{ color: umurHari(inv.date) > 30 ? COLOR.danger : COLOR.inkSoft }}>{umurHari(inv.date)} hari</td>
                    <td className="px-4 py-2.5 text-right"><button onClick={() => openPay("invoice", inv)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Catat Pembayaran</button></td>
                  </tr>
                );
              })}
              {invoiceARList.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada piutang tersisa — semua Faktur Penjualan sudah lunas.</td></tr>}
              {invoiceARList.length > 0 && arShown.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada piutang yang cocok dengan "{arSearch}".</td></tr>}
            </tbody>
          </ResponsiveTable>

          <div className="text-xs font-medium mb-2 mt-6" style={{ color: COLOR.inkSoft }}>DP diterima (SO belum difaktur)</div>
          <ResponsiveTable minWidth={600} colorConfig={COLOR}>
            <thead>
              <tr style={{ background: COLOR.primarySoft }}>
                {["No. SO", "Pelanggan", "Total SO", "DP Diterima", "Tanggal SO", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {dpShown.map((so) => (
                <tr key={so.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2.5 tabular-nums font-semibold" style={{ color: COLOR.ink }}>{so.soNumber}</td>
                  <td className="px-4 py-2.5" style={{ color: COLOR.ink }}>{findName(customers, so.customerId)}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.inkSoft }}>{fmtIDR((so.items || []).reduce((s, it) => s + it.qty * it.unitPrice, 0))}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.good }}>{fmtIDR(soDPAmount ? soDPAmount(so.id) : 0)}</td>
                  <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(so.date)}</td>
                  <td className="px-4 py-2.5 text-right"><button onClick={() => openPay("dp", so)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Tambah DP</button></td>
                </tr>
              ))}
              {dpShown.length === 0 && <tr><td colSpan={6} className="text-center py-6 text-sm" style={{ color: COLOR.inkSoft }}>Belum ada DP yang tercatat untuk SO yang belum difaktur.</td></tr>}
            </tbody>
          </ResponsiveTable>
          <div className="flex justify-end mt-2">
            <button onClick={() => setPayModal({ kind: "dp-pick" })} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.accent }}>+ Catat DP untuk SO lain</button>
          </div>
        </div>
      )}

      {/* SUBTAB 2: HUTANG (AP) */}
      {subTab === "ap" && (
        <div>
        <SearchBar value={apSearch} onChange={setApSearch} placeholder="Cari no. faktur vendor, no. PO, nama supplier, tanggal, atau nominal..." shown={apShown.length} total={pInvoiceAPList.length} COLOR={COLOR} />
        <ResponsiveTable minWidth={750} colorConfig={COLOR}>
          <thead>
            <tr style={{ background: COLOR.primarySoft }}>
              {["No. Faktur Vendor", "Supplier", "Total Tagihan", "Sudah Dibayar", "Sisa Hutang", "Tanggal Faktur", "Umur (hari)", ""].map((h) => (
                <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[...apShown].sort(byOldest).map(({ inv, total, sisa }) => {
              const paid = typeof pInvoicePaidAmount === "function" ? pInvoicePaidAmount(inv.id) : 0;
              return (
                <tr key={inv.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-2.5 tabular-nums font-semibold" style={{ color: COLOR.ink }}>{inv.noFaktur}</td>
                  <td className="px-4 py-2.5" style={{ color: COLOR.ink }}>{findName(suppliers, inv.supplierId)}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.inkSoft }}>{fmtIDR(total)}</td>
                  <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.good }}>{fmtIDR(paid)}</td>
                  <td className="px-4 py-2.5 tabular-nums font-medium" style={{ color: COLOR.danger }}>{fmtIDR(sisa)}</td>
                  <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(inv.date)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-xs font-medium" style={{ color: umurHari(inv.date) > 30 ? COLOR.danger : COLOR.inkSoft }}>{umurHari(inv.date)} hari</td>
                  <td className="px-4 py-2.5 text-right"><button onClick={() => openPay("pInvoice", inv)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Bayar Hutang</button></td>
                </tr>
              );
            })}
            {pInvoiceAPList.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada hutang tersisa — semua Faktur Pembelian sudah lunas.</td></tr>}
            {pInvoiceAPList.length > 0 && apShown.length === 0 && <tr><td colSpan={8} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada hutang yang cocok dengan "{apSearch}".</td></tr>}
          </tbody>
        </ResponsiveTable>
        </div>
      )}

      {/* RIWAYAT PEMBAYARAN: sub-tab Penerimaan / Ke Supplier, masing-masing punya tampilan per pembayaran, per faktur lunas (+ rekap potongan untuk pelanggan) */}
      {subTab === "history" && (
        <div className="mb-3 no-print">
          <div className="flex gap-1 mb-2">
            {[["in", `Penerimaan dari Pelanggan (${filteredPaymentsIn.length})`], ["out", `Pembayaran ke Supplier (${filteredPaymentsOut.length})`]].map(([id, label]) => (
              <button key={id} onClick={() => { setHistView(id); setHistMode("pay"); }} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer border"
                style={{ borderColor: COLOR.border, background: histView === id ? COLOR.primary : "transparent", color: histView === id ? "#fff" : COLOR.ink }}>{label}</button>
            ))}
          </div>
          <div className="flex gap-1 p-1 rounded-lg w-fit" style={{ background: COLOR.primarySoft }}>
            {[["pay", "Per Pembayaran"], ["lunas", "Per Faktur Lunas"], ...(histView === "in" ? [["potongan", "Rekap Potongan Pajak"]] : [])].map(([id, label]) => (
              <button key={id} onClick={() => setHistMode(id)} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer"
                style={{ background: histMode === id ? COLOR.primary : "transparent", color: histMode === id ? "#fff" : COLOR.primary }}>{label}</button>
            ))}
          </div>
        </div>
      )}

      {/* PENERIMAAN PEMBAYARAN DARI PELANGGAN (DENGAN FILTER TANGGAL) */}
      {subTab === "history" && histView === "in" && histMode === "pay" && (
        <div>
          <div className="text-xs font-medium mb-2" style={{ color: COLOR.inkSoft }}>Pembayaran Masuk (Pelanggan / DP)</div>
          <ResponsiveTable minWidth={700} colorConfig={COLOR}>
            <thead>
              <tr style={{ background: COLOR.primarySoft }}>
                {["Tanggal", "Tipe", "Referensi", "Pelanggan", "Jumlah", "Metode", "Rekening", "Catatan", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...filteredPaymentsIn].sort((a, b) => new Date(b.date) - new Date(a.date)).map((p) => {
                const inv = (invoices || []).find((x) => x.id === p.invoiceId);
                const so = (sos || []).find((x) => x.id === p.soId);
                const ref = inv ? inv.noFaktur : so ? so.soNumber : "-";
                const invSO = inv && !inv.customerId ? (sos || []).find((x) => x.id === inv.soId) : null;
                const custId = inv?.customerId || invSO?.customerId || so?.customerId;
                return (
                  <tr key={p.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(p.date)}</td>
                    <td className="px-4 py-2.5"><Badge tone="good" colorConfig={COLOR}>{p.type || "Pelunasan"}</Badge></td>
                    <td className="px-4 py-2.5 tabular-nums text-xs font-semibold" style={{ color: COLOR.ink }}>{ref}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.ink }}>{custId ? findName(customers, custId) : "-"}</td>
                    <td className="px-4 py-2.5 tabular-nums font-medium" style={{ color: COLOR.good }}>
                      {fmtIDR(p.amount)}
                      {potonganTotal(p) > 0 && (
                        <div className="text-[10px] font-normal mt-0.5" style={{ color: COLOR.inkSoft }}>
                          + potongan {fmtIDR(potonganTotal(p))}: {(p.potongan || []).map((x) => `${potonganLabel(x.kind)} ${fmtIDR(x.amount)}`).join(", ")}{p.buktiNo ? ` · bukti ${p.buktiNo}` : ""}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{p.method}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{resolveCashAccount(cashAccts, { accountId: p.accountId, method: p.method, taxType: (inv || so)?.taxType })?.name || "-"}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{p.note || "-"}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button onClick={() => openEditPay("edit-in", p)} className="text-xs mr-3 font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Edit</button>
                      <button onClick={() => deletePaymentIn(p.id)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.danger }}>Hapus</button>
                    </td>
                  </tr>
                );
              })}
              {filteredPaymentsIn.length === 0 && <tr><td colSpan={9} className="text-center py-6 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada pembayaran masuk pada periode ini.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {/* PEMBAYARAN KE SUPPLIER (DENGAN FILTER TANGGAL) */}
      {subTab === "history" && histView === "out" && histMode === "pay" && (
        <div>
          <div className="text-xs font-medium mb-2" style={{ color: COLOR.inkSoft }}>Pembayaran Keluar (Supplier / Faktur Pembelian)</div>
          <ResponsiveTable minWidth={700} colorConfig={COLOR}>
            <thead>
              <tr style={{ background: COLOR.primarySoft }}>
                {["Tanggal", "No. Faktur Vendor / PO", "Supplier", "Jumlah", "Metode", "Rekening", "Catatan", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...filteredPaymentsOut].sort((a, b) => new Date(b.date) - new Date(a.date)).map((p) => {
                const inv = (pInvoices || []).find((x) => x.id === p.pInvoiceId);
                const po = (pos || []).find((x) => x.id === p.poId);
                const ref = inv ? inv.noFaktur : po ? po.poNumber : "-";
                const invPO = inv && !inv.supplierId ? (pos || []).find((x) => x.id === inv.poId) : null;
                const suppId = inv?.supplierId || invPO?.supplierId || po?.supplierId;
                return (
                  <tr key={p.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(p.date)}</td>
                    <td className="px-4 py-2.5 tabular-nums text-xs font-semibold" style={{ color: COLOR.ink }}>{ref}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.ink }}>{suppId ? findName(suppliers, suppId) : "-"}</td>
                    <td className="px-4 py-2.5 tabular-nums font-medium" style={{ color: COLOR.danger }}>{fmtIDR(p.amount)}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{p.method}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{resolveCashAccount(cashAccts, { accountId: p.accountId, method: p.method, taxType: inv?.taxType })?.name || "-"}</td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{p.note || "-"}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button onClick={() => openEditPay("edit-out", p)} className="text-xs mr-3 font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Edit</button>
                      <button onClick={() => deletePaymentOut(p.id)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.danger }}>Hapus</button>
                    </td>
                  </tr>
                );
              })}
              {filteredPaymentsOut.length === 0 && <tr><td colSpan={8} className="text-center py-6 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada pembayaran keluar pada periode ini.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {/* PER FAKTUR LUNAS / REKAP POTONGAN PAJAK (dulu Laporan > Pelunasan), dipisah per pihak */}
      {subTab === "history" && histMode !== "pay" && (
        <PelunasanReport
          kind={histView === "out" ? "purchase" : histMode === "potongan" ? "potongan" : "sales"}
          start={startDate} end={endDate} canSeePurchase
          invoices={invoices} pInvoices={pInvoices} sos={sos} pos={pos} customers={customers} suppliers={suppliers}
          paymentsIn={paymentsIn} paymentsOut={paymentsOut} returns={returns} pReturns={pReturns}
          invoiceTotal={invoiceTotal} pInvoiceTotal={pInvoiceTotal} invoiceDPAmount={invoiceDPAmount}
          invoiceReturnedAmount={invoiceReturnedAmount} pInvoiceReturnedAmount={pInvoiceReturnedAmount}
          findName={findName} fmtDate={fmtDate} fmtIDR={fmtIDR} COLOR={COLOR}
          companyName={companyName} printStyle={reportPrintStyle}
        />
      )}

      {/* SUBTAB 4: BIAYA OPERASIONAL (DENGAN FILTER TANGGAL) */}
      {/* REKAP PIUTANG PER CUSTOMER (umur piutang, bisa dicetak) */}
      {subTab === "ar" && arView === "rekap" && (
        <ArRecap
          rows={invoiceARList.map(({ inv, sisa }) => {
            const so = (sos || []).find((x) => x.id === inv.soId);
            const custId = inv.isDirect ? inv.customerId : so?.customerId;
            return { inv, sisa, custId, custName: arCustName(inv) };
          })}
          today={todayISO()} fmtIDR={fmtIDR} fmtDate={fmtDate} COLOR={COLOR}
        />
      )}

      {/* DAFTAR TAGIHAN UNTUK SALES */}
      {subTab === "ar" && arView === "tagihan" && (
        <CollectionList
          invoices={invoices} sos={sos} customers={customers} sisaOf={getInvoiceSisa}
          today={todayISO()} fmtIDR={fmtIDR} fmtDate={fmtDate} COLOR={COLOR}
        />
      )}

      {subTab === "expenses" && (
        <div>
          <div className="flex justify-end mb-3">
            <Button onClick={openNewExp} colorConfig={COLOR}><Plus size={15} /> Catat Biaya Operasional</Button>
          </div>
          <ResponsiveTable minWidth={600} colorConfig={COLOR}>
            <thead>
              <tr style={{ background: COLOR.primarySoft }}>
                {["Tanggal", "Kategori", "Jumlah Kas Keluar", "Dibayar dari", "Catatan / Keterangan", ""].map((h) => (
                  <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {[...filteredExpenses].sort((a, b) => new Date(b.date) - new Date(a.date)).map((e) => {
                const isPrepaid = e.category === "Sewa Dibayar di Muka (Prepaid 1 Tahun)";
                const monthlyVal = isPrepaid ? e.amount / 12 : e.amount;

                return (
                  <tr key={e.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{fmtDate(e.date)}</td>
                    <td className="px-4 py-2.5">
                      <Badge tone={isPrepaid ? "warn" : "neutral"} colorConfig={COLOR}>{e.category}</Badge>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums" style={{ color: COLOR.ink }}>
                      {fmtIDR(e.amount)}
                      {isPrepaid && (
                        <span className="block text-[10px] text-emerald-800 font-semibold mt-0.5">
                          (Beban Amortisasi: {fmtIDR(monthlyVal)} / bulan)
                        </span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-xs" style={{ color: COLOR.inkSoft }}>{acctName(e.accountId)}</td>
                    <td className="px-4 py-2.5" style={{ color: COLOR.inkSoft }}>{e.note || "-"}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap">
                      <button onClick={() => openEditExp(e)} className="text-xs mr-3 font-semibold cursor-pointer" style={{ color: COLOR.accent }}>Edit</button>
                      <button onClick={() => removeExpense(e.id)} className="text-xs font-semibold cursor-pointer" style={{ color: COLOR.danger }}>Hapus</button>
                    </td>
                  </tr>
                );
              })}
              {filteredExpenses.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Belum ada biaya operasional tercatat pada periode ini.</td></tr>}
            </tbody>
          </ResponsiveTable>
        </div>
      )}

      {payDialog}

      {/* MODAL CATAT BIAYA OPERASIONAL */}
      {expModal && (
        <Modal title={editingExpId ? "Edit Biaya Operasional" : "Catat Biaya Operasional"} onClose={closeExpModal} colorConfig={COLOR}>
          <Field label="Kategori Biaya" colorConfig={COLOR}>
            <Select value={expForm.category} onChange={(e) => setExpForm({ ...expForm, category: e.target.value })} colorConfig={COLOR}>
              {EXPENSE_CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Jumlah Pengeluaran Kas (Rp)" colorConfig={COLOR}><TextInput type="number" value={expForm.amount} onChange={(e) => setExpForm({ ...expForm, amount: e.target.value })} placeholder="0" colorConfig={COLOR} /></Field>
          <Field label="Dibayar dari" colorConfig={COLOR}>
            <Select value={expForm.accountId || defaultExpAcct()} onChange={(e) => setExpForm({ ...expForm, accountId: e.target.value })} colorConfig={COLOR}>
              {cashAccts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Tanggal Pengeluaran" colorConfig={COLOR}><TextInput type="date" value={expForm.date} onChange={(e) => setExpForm({ ...expForm, date: e.target.value })} colorConfig={COLOR} /></Field>
          <Field label="Catatan / Keterangan (opsional)" colorConfig={COLOR}><TextInput value={expForm.note} onChange={(e) => setExpForm({ ...expForm, note: e.target.value })} placeholder="Contoh: Sewa Gudang Periode Sep 2026" colorConfig={COLOR} /></Field>
          <Button onClick={submitExpense} className="w-full justify-center mt-2 cursor-pointer" colorConfig={COLOR}>{editingExpId ? "Simpan Perubahan" : "Simpan Biaya Operasional"}</Button>
        </Modal>
      )}
    </div>
  );
}
