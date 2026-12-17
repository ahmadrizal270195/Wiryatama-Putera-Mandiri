// =====================================================================
//  LABA RUGI OPERASIONAL PER PERIODE — satu sumber rumus
//  Dipakai oleh menu Keuangan > Laba Rugi dan ringkasan margin di Laporan > Penjualan.
//  invoiceProfitRows = [{ id, dpp, retVal, cogsNet, ... }] dari computeInvoiceProfit (satu per faktur dalam periode).
// =====================================================================
import { PREPAID_CATEGORY, prepaidExpenseInRange, disposalValue } from "./expenseRules";
import { potonganOf, potonganLabel } from "./paymentDeductions";
import { computeBill, diskonDPP } from "./billing";

export function computePnL({ invoiceProfitRows, filteredInvoices, expenses, disposals, pInvoices, paymentsIn, start, end }) {
  const inRange = (dateStr) => dateStr >= start && dateStr <= end;
  let grossSalesDPP = 0;
  let salesReturnsVal = 0;
  let totalCOGS = 0;

  invoiceProfitRows.forEach((r) => {
    grossSalesDPP += r.dpp;
    salesReturnsVal += r.retVal;
    totalCOGS += r.cogsNet;
  });

  // Diskon di faktur (item + nota): grossSalesDPP sudah NET setelah diskon, jadi Penjualan sebelum diskon = net + diskon.
  const diskonPenjualan = (filteredInvoices || []).reduce((s, inv) => s + diskonDPP(computeBill(inv)), 0);
  const salesBeforeDiscount = grossSalesDPP + diskonPenjualan;

  const netSales = Math.max(0, grossSalesDPP - salesReturnsVal);
  const grossProfit = netSales - totalCOGS;

  let periodExpenses = 0;
  // Rincian beban operasional per kategori akun (buat ditampilkan & dicetak)
  const expenseByCategory = {};
  (expenses || []).forEach((e) => {
    if (e.category === PREPAID_CATEGORY) {
      // Sewa dibayar di muka: 1/12 per bulan selama 12 bulan, bukan sekaligus di bulan bayar
      const v = prepaidExpenseInRange(e.amount, e.date, start, end);
      if (v > 0) { periodExpenses += v; expenseByCategory[PREPAID_CATEGORY] = (expenseByCategory[PREPAID_CATEGORY] || 0) + v; }
      return;
    }
    if (!inRange(e.date)) return;
    const val = Number(e.amount) || 0;
    periodExpenses += val;
    const cat = e.category || "Lain-lain";
    expenseByCategory[cat] = (expenseByCategory[cat] || 0) + val;
  });
  // Potongan saat pelanggan membayar (biaya admin bank / potongan lain) = beban periode tanggal bayar.
  // PPN dipungut & PPh dipotong BUKAN beban (pajak dibayar di muka / bukan pendapatan).
  (paymentsIn || []).forEach((p) => {
    if (!inRange(p.date)) return;
    ["admin", "lain"].forEach((k) => {
      const v = potonganOf(p, k);
      if (!v) return;
      const cat = `${potonganLabel(k)} (dipotong pelanggan)`;
      periodExpenses += v;
      expenseByCategory[cat] = (expenseByCategory[cat] || 0) + v;
    });
  });
  // Pemusnahan stok (kedaluwarsa / rusak) = beban sebesar nilai modal barang yang dimusnahkan
  (disposals || []).forEach((d) => {
    if (!inRange(d.date)) return;
    const v = disposalValue(d);
    if (v > 0) expenseByCategory["Pemusnahan Stok"] = (expenseByCategory["Pemusnahan Stok"] || 0) + v;
    periodExpenses += v;
  });
  const expenseCategoryList = Object.entries(expenseByCategory)
    .filter(([, v]) => v > 0)
    .sort((a, b) => b[1] - a[1]);

  // Ongkir dari Faktur Pembelian sengaja TIDAK masuk HPP (biar cost produk tetap murni
  // harga barang), tapi tetap dihitung sebagai beban operasional periode berjalan.
  const ongkirPembelian = (pInvoices || []).filter((pi) => inRange(pi.date))
    .reduce((s, pi) => s + (Number(pi.ongkir) || 0), 0);
  periodExpenses += ongkirPembelian;

  // Fee yang dipotong dari tagihan penjualan = beban (uang yang diterima berkurang, DPP tetap).
  const feePenjualan = (filteredInvoices || []).reduce((s, inv) => s + computeBill(inv).fee, 0);
  periodExpenses += feePenjualan;
  // Fee / potongan yang diberikan supplier di faktur pembelian = pendapatan lain-lain.
  const feePembelian = (pInvoices || []).filter((pi) => inRange(pi.date)).reduce((s, pi) => s + computeBill(pi).fee, 0);

  // Ongkir di Faktur Penjualan ditagihkan ke customer = pendapatan lain (di luar Penjualan/HPP, sama seperti jurnal
  // "Pendapatan Ongkir"). Tidak ikut diretur kalau barang diretur, dan tidak masuk margin kotor.
  const ongkirPenjualan = (filteredInvoices || []).reduce((s, inv) => s + computeBill(inv).ongkir, 0);

  const netProfit = grossProfit - periodExpenses + feePembelian + ongkirPenjualan;

  return { grossSalesDPP, salesBeforeDiscount, diskonPenjualan, salesReturnsVal, netSales, totalCOGS, grossProfit, periodExpenses, expenseCategoryList, ongkirPembelian, ongkirPenjualan, feePenjualan, feePembelian, netProfit };
}
