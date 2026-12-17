import React, { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { Eyebrow, Card, Button, Field, TextInput } from "../components/UIComponents";
import AccountingModule from "./AccountingModule";
import { computePnL } from "../pnl";

// Menu Keuangan: tab Daftar Akun, Saldo Awal, Jurnal, Kas & Bank, Buku Besar, Neraca Saldo, Neraca, Laba Rugi, Arus Kas.
// Tab-tab akuntansi ada di AccountingModule; Laba Rugi (operasional, dulu di Laporan) dikirim ke sana sebagai pnlView.
const ymd = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

function LabaRugi({ invoices, pInvoices, paymentsIn, expenses, disposals, invoiceProfit, fmtIDR, fmtDate, todayISO, COLOR, companyName }) {
  const today = todayISO();
  const [start, setStart] = useState(() => `${today.slice(0, 8)}01`);
  const [end, setEnd] = useState(today);

  const filteredInvoices = useMemo(() => (invoices || []).filter((inv) => inv.date >= start && inv.date <= end), [invoices, start, end]);
  const invoiceProfitRows = useMemo(() => filteredInvoices.map((inv) => ({ id: inv.id, ...invoiceProfit(inv) })), [filteredInvoices, invoiceProfit]);
  const pnlData = useMemo(
    () => computePnL({ invoiceProfitRows, filteredInvoices, expenses, disposals, pInvoices, paymentsIn, start, end }),
    [invoiceProfitRows, filteredInvoices, expenses, disposals, pInvoices, paymentsIn, start, end]
  );

  const preset = (kind) => {
    const t = new Date(today);
    if (kind === "month") { setStart(`${today.slice(0, 8)}01`); setEnd(today); }
    else if (kind === "lastMonth") { setStart(ymd(new Date(t.getFullYear(), t.getMonth() - 1, 1))); setEnd(ymd(new Date(t.getFullYear(), t.getMonth(), 0))); }
    else if (kind === "year") { setStart(`${t.getFullYear()}-01-01`); setEnd(today); }
  };

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-3 gap-y-0 mb-5 p-3 bg-white rounded-xl border no-print" style={{ borderColor: COLOR.border }}>
        <Field label="Dari Tanggal"><TextInput type="date" value={start} onChange={(e) => setStart(e.target.value)} /></Field>
        <Field label="Sampai Tanggal"><TextInput type="date" value={end} onChange={(e) => setEnd(e.target.value)} /></Field>
        <div className="flex gap-2 pb-3">
          <Button onClick={() => preset("month")} variant="ghost" className="text-xs">Bulan Ini</Button>
          <Button onClick={() => preset("lastMonth")} variant="ghost" className="text-xs">Bulan Lalu</Button>
          <Button onClick={() => preset("year")} variant="ghost" className="text-xs">Tahun Ini</Button>
        </div>
      </div>

    <div className="space-y-4 max-w-3xl">
      <Card className="!p-6 bg-white printable-area">
        <div className="relative border-b pb-3 mb-4 text-center">
          <div className="text-base font-bold uppercase tracking-wide" style={{ color: COLOR.ink }}>{companyName || "PT WIRYATAMA PUTERA MANDIRI"}</div>
          <h3 className="font-bold text-sm uppercase" style={{ color: COLOR.primary }}>Laporan Laba Rugi Operasional</h3>
          <p className="text-xs text-gray-500">Periode: {fmtDate(start)} s/d {fmtDate(end)}</p>
          <div className="absolute right-0 top-0 no-print">
            <Button onClick={() => window.print()} variant="ghost" className="text-xs">
              <Printer size={14} /> Cetak Laporan
            </Button>
          </div>
        </div>

        <div className="space-y-3 text-sm tabular-nums">
          {(pnlData.salesReturnsVal > 0 || pnlData.diskonPenjualan > 0.5) ? (
            <>
              <div className="flex justify-between py-1.5 border-b text-gray-700">
                <span>Penjualan (DPP, sebelum diskon)</span>
                <span className="font-semibold">{fmtIDR(pnlData.salesBeforeDiscount)}</span>
              </div>
              {pnlData.diskonPenjualan > 0.5 && (
                <div className="flex justify-between py-1.5 border-b text-red-600 pl-4">
                  <span>(-) Diskon Penjualan</span>
                  <span className="font-semibold">- {fmtIDR(pnlData.diskonPenjualan)}</span>
                </div>
              )}
              {pnlData.salesReturnsVal > 0 && (
                <div className="flex justify-between py-1.5 border-b text-red-600 pl-4">
                  <span>(-) Retur Penjualan</span>
                  <span className="font-semibold">- {fmtIDR(pnlData.salesReturnsVal)}</span>
                </div>
              )}
              <div className="flex justify-between py-2 border-b-2 font-bold text-emerald-900 bg-emerald-50/50 px-2 rounded">
                <span>Penjualan Bersih (Net Sales)</span>
                <span>{fmtIDR(pnlData.netSales)}</span>
              </div>
            </>
          ) : (
            <div className="flex justify-between py-2 border-b-2 font-bold text-emerald-900 bg-emerald-50/50 px-2 rounded">
              <span>Penjualan Bersih (Sales DPP)</span>
              <span>{fmtIDR(pnlData.netSales)}</span>
            </div>
          )}

          <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
            <span>(-) Harga Pokok Penjualan (HPP)</span>
            <span className="text-red-600">- {fmtIDR(pnlData.totalCOGS)}</span>
          </div>
          <div className="flex justify-between py-2 border-b-2 font-bold text-emerald-900 bg-emerald-50 px-2 rounded">
            <span>Laba Kotor (Gross Profit)</span>
            <span>{fmtIDR(pnlData.grossProfit)}</span>
          </div>

          <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
            <span>(-) Beban Operasional Lainnya</span>
            <span className="text-red-600">- {fmtIDR(pnlData.periodExpenses - pnlData.ongkirPembelian - pnlData.feePenjualan)}</span>
          </div>
          {/* Rincian per kategori akun beban */}
          {pnlData.expenseCategoryList.map(([cat, val]) => (
            <div key={cat} className="flex justify-between py-1 border-b border-dashed text-xs text-gray-600 pl-10">
              <span>{cat}</span>
              <span className="tabular-nums">{fmtIDR(val)}</span>
            </div>
          ))}
          {pnlData.ongkirPembelian > 0 && (
            <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
              <span>(-) Ongkir Pembelian (dari Faktur Pembelian)</span>
              <span className="text-red-600">- {fmtIDR(pnlData.ongkirPembelian)}</span>
            </div>
          )}
          {pnlData.feePenjualan > 0 && (
            <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
              <span>(-) Fee Penjualan (dipotong dari faktur)</span>
              <span className="text-red-600">- {fmtIDR(pnlData.feePenjualan)}</span>
            </div>
          )}
          {pnlData.ongkirPenjualan > 0 && (
            <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
              <span>(+) Pendapatan Ongkir (ditagihkan ke customer)</span>
              <span className="text-emerald-700">+ {fmtIDR(pnlData.ongkirPenjualan)}</span>
            </div>
          )}
          {pnlData.feePembelian > 0 && (
            <div className="flex justify-between py-1.5 border-b text-gray-700 pl-4">
              <span>(+) Fee / Potongan dari Supplier</span>
              <span className="text-emerald-700">+ {fmtIDR(pnlData.feePembelian)}</span>
            </div>
          )}

          <div className={`flex justify-between py-3 border-b-2 text-base font-extrabold px-3 rounded mt-4 ${pnlData.netProfit >= 0 ? 'bg-emerald-100 text-emerald-900' : 'bg-red-100 text-red-900'}`}>
            <span>Laba / (Rugi) Bersih Operasional</span>
            <span className="whitespace-nowrap">{fmtIDR(pnlData.netProfit)}</span>
          </div>
        </div>
      </Card>
    </div>
    </div>
  );
}

export default function KeuanganModule(props) {
  const { COLOR } = props;
  return (
    <div>
      <Eyebrow>Laporan Keuangan</Eyebrow>
      <h2 className="text-xl font-semibold mb-4" style={{ color: COLOR.ink }}>Keuangan</h2>
      <AccountingModule {...props} pnlView={<LabaRugi {...props} />} />
    </div>
  );
}
