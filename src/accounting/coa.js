// =====================================================================
//  DAFTAR AKUN (CHART OF ACCOUNTS) BAWAAN
//  type: aset | liabilitas | ekuitas | pendapatan | hpp | beban
//  normal: sisi saldo normal ("D" debit / "K" kredit)
//  Akun kas & bank bisa ditambah di Pengaturan Akuntansi (kode 1-11xx).
// =====================================================================
export const ACCOUNT_TYPES = [
  { id: "aset", label: "Aset", normal: "D", group: "neraca" },
  { id: "liabilitas", label: "Liabilitas", normal: "K", group: "neraca" },
  { id: "ekuitas", label: "Ekuitas", normal: "K", group: "neraca" },
  { id: "pendapatan", label: "Pendapatan", normal: "K", group: "labarugi" },
  { id: "hpp", label: "Harga Pokok Penjualan", normal: "D", group: "labarugi" },
  { id: "beban", label: "Beban", normal: "D", group: "labarugi" },
];

// Kode akun yang dipakai jurnal otomatis (jangan dihapus / diubah kodenya)
export const AC = {
  KAS: "1-1100", BANK: "1-1200",
  PIUTANG: "1-2100", PERSEDIAAN: "1-2200", PPN_MASUKAN: "1-2300", PPH_DIMUKA: "1-2400", SEWA_DIMUKA: "1-2500",
  ASET_TETAP: "1-3000", AKUM_PENYUSUTAN: "1-3900",
  HUTANG: "2-1100", PPN_KELUARAN: "2-1200", UANG_MUKA_PELANGGAN: "2-1300", HUTANG_PAJAK: "2-1400", PINJAMAN: "2-2100",
  MODAL: "3-1000", LABA_DITAHAN: "3-2000", PRIVE: "3-3000",
  PENJUALAN: "4-1000", RETUR_PENJUALAN: "4-1100", DISKON_PENJUALAN: "4-1200", PENDAPATAN_ONGKIR: "4-2000", PENDAPATAN_LAIN: "4-9000",
  HPP: "5-1000",
  GAJI: "6-1100", UANG_MAKAN: "6-1150", SEWA: "6-1200", TRANSPORTASI: "6-1300", UTILITAS: "6-1400", LISTRIK: "6-1410", INTERNET: "6-1420", PERIZINAN: "6-1500",
  FEE_PENJUALAN: "6-1600", ONGKIR_PEMBELIAN: "6-1700", PEMUSNAHAN: "6-1800", ADMIN_BANK: "6-1900", SELISIH_STOK: "6-1950", POTONGAN_LAIN: "6-1910", BEBAN_LAIN: "6-9000",
};

export const DEFAULT_ACCOUNTS = [
  { code: AC.KAS, name: "Kas", type: "aset", system: true },
  { code: AC.BANK, name: "Bank Utama", type: "aset", system: true },
  { code: AC.PIUTANG, name: "Piutang Usaha", type: "aset", system: true },
  { code: AC.PERSEDIAAN, name: "Persediaan Barang Dagang", type: "aset", system: true },
  { code: AC.PPN_MASUKAN, name: "PPN Masukan", type: "aset", system: true },
  { code: AC.PPH_DIMUKA, name: "PPh Dibayar di Muka (PPh 22/23)", type: "aset", system: true },
  { code: AC.SEWA_DIMUKA, name: "Sewa Dibayar di Muka", type: "aset", system: true },
  { code: AC.ASET_TETAP, name: "Aset Tetap (Harga Perolehan)", type: "aset", system: true },
  { code: AC.AKUM_PENYUSUTAN, name: "Akumulasi Penyusutan", type: "aset", contra: true, system: true },
  { code: AC.HUTANG, name: "Hutang Usaha", type: "liabilitas", system: true },
  { code: AC.PPN_KELUARAN, name: "PPN Keluaran", type: "liabilitas", system: true },
  { code: AC.UANG_MUKA_PELANGGAN, name: "Uang Muka Pelanggan (DP)", type: "liabilitas", system: true },
  { code: AC.HUTANG_PAJAK, name: "Hutang Pajak Lainnya", type: "liabilitas", system: true },
  { code: AC.PINJAMAN, name: "Hutang Bank / Pinjaman", type: "liabilitas", system: true },
  { code: AC.MODAL, name: "Modal Disetor", type: "ekuitas", system: true },
  { code: AC.LABA_DITAHAN, name: "Saldo Laba Ditahan", type: "ekuitas", system: true },
  { code: AC.PRIVE, name: "Prive / Dividen", type: "ekuitas", contra: true, system: true },
  { code: AC.PENJUALAN, name: "Penjualan", type: "pendapatan", system: true },
  { code: AC.RETUR_PENJUALAN, name: "Retur Penjualan", type: "pendapatan", contra: true, system: true },
  { code: AC.DISKON_PENJUALAN, name: "Diskon Penjualan", type: "pendapatan", contra: true, system: true },
  { code: AC.PENDAPATAN_ONGKIR, name: "Pendapatan Ongkir", type: "pendapatan", system: true },
  { code: AC.PENDAPATAN_LAIN, name: "Pendapatan Lain-lain", type: "pendapatan", system: true },
  { code: AC.HPP, name: "Harga Pokok Penjualan", type: "hpp", system: true },
  { code: AC.GAJI, name: "Beban Gaji Karyawan", type: "beban", system: true },
  { code: AC.UANG_MAKAN, name: "Beban Uang Makan & Konsumsi", type: "beban", system: true },
  { code: AC.SEWA, name: "Beban Sewa", type: "beban", system: true },
  { code: AC.TRANSPORTASI, name: "Beban Transportasi & Logistik", type: "beban", system: true },
  { code: AC.UTILITAS, name: "Beban Utilitas", type: "beban", system: true },
  { code: AC.LISTRIK, name: "Beban Listrik", type: "beban", system: true },
  { code: AC.INTERNET, name: "Beban Internet & Telepon", type: "beban", system: true },
  { code: AC.PERIZINAN, name: "Beban Perizinan & Legalitas", type: "beban", system: true },
  { code: AC.FEE_PENJUALAN, name: "Beban Fee Penjualan", type: "beban", system: true },
  { code: AC.ONGKIR_PEMBELIAN, name: "Beban Ongkir Pembelian", type: "beban", system: true },
  { code: AC.PEMUSNAHAN, name: "Beban Pemusnahan Stok", type: "beban", system: true },
  { code: AC.POTONGAN_LAIN, name: "Beban Potongan Lain Pelanggan", type: "beban", system: true },
  { code: AC.SELISIH_STOK, name: "Beban Selisih Stok (Opname)", type: "beban", system: true },
  { code: AC.ADMIN_BANK, name: "Beban Admin Bank", type: "beban", system: true },
  { code: AC.BEBAN_LAIN, name: "Beban Lain-lain", type: "beban", system: true },
];

// Kategori Biaya Operasional (menu Finance) -> akun beban
export const EXPENSE_ACCOUNT = {
  "Sewa Gudang (Bulanan)": AC.SEWA,
  "Transportasi & Logistik": AC.TRANSPORTASI,
  "Gaji Karyawan": AC.GAJI,
  "Uang Makan & Konsumsi": AC.UANG_MAKAN,
  "Listrik (PLN / Token)": AC.LISTRIK,
  "Internet & Telepon": AC.INTERNET,
  "Utilitas": AC.UTILITAS,
  "Perizinan & Legalitas": AC.PERIZINAN,
  "Lainnya": AC.BEBAN_LAIN,
};

// Daftar kategori yang tampil di form Biaya Operasional (satu sumber untuk form, laporan, dan jurnal)
export const EXPENSE_CATEGORIES = [
  "Sewa Gudang (Bulanan)",
  "Sewa Dibayar di Muka (Prepaid 1 Tahun)",
  "Transportasi & Logistik",
  "Gaji Karyawan",
  "Uang Makan & Konsumsi",
  "Listrik (PLN / Token)",
  "Internet & Telepon",
  "Utilitas",
  "Perizinan & Legalitas",
  "Lainnya",
];

export const typeOf = (id) => ACCOUNT_TYPES.find((t) => t.id === id);

// Saldo normal sebuah akun (akun kontra berlawanan dengan tipenya)
export function normalSide(acc) {
  const base = typeOf(acc?.type)?.normal || "D";
  return acc?.contra ? (base === "D" ? "K" : "D") : base;
}

// Pembukuan langsung berjalan mulai tanggal ini (tanpa menunggu Saldo Awal) kalau belum diatur manual.
export const DEFAULT_START_DATE = "2026-12-01";

// group: rekening yang dipakai otomatis untuk pembayaran faktur PPN ("ppn") atau Non-PPN ("nonppn")
export const DEFAULT_CASH_ACCOUNTS = [
  { id: "kas", code: AC.KAS, name: "Kas", kind: "kas" },
  { id: "bank1", code: AC.BANK, name: "Bank Rekening PT", kind: "bank", group: "ppn" },
  { id: "bank2", code: "1-1210", name: "Bank Rekening Owner", kind: "bank", group: "nonppn" },
];

// Pengaturan efektif: tanggal mulai bawaan + pastikan ada rekening bank untuk faktur PPN dan Non-PPN.
// Hanya melengkapi yang kosong; pilihan yang sudah disimpan pengguna tidak diubah.
export function withAccountingDefaults(settings) {
  const s = { ...(settings || {}) };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s.startDate || "")) s.startDate = DEFAULT_START_DATE;
  const cash = (s.cashAccounts?.length ? s.cashAccounts : DEFAULT_CASH_ACCOUNTS).map((c) => ({ ...c }));
  if (!cash.some((c) => c.kind === "bank" && c.group === "ppn")) {
    const firstBank = cash.find((c) => c.kind === "bank" && !c.group);
    if (firstBank) firstBank.group = "ppn";
  }
  if (!cash.some((c) => c.kind === "bank" && c.group === "nonppn")) {
    const used = new Set(cash.map((c) => c.code));
    const ids = new Set(cash.map((c) => c.id));
    let n = 1210; while (used.has(`1-${n}`)) n++;
    let id = "bank2"; while (ids.has(id)) id += "x";
    cash.push({ id, code: `1-${n}`, name: "Bank Rekening Owner", kind: "bank", group: "nonppn" });
  }
  s.cashAccounts = cash;
  return s;
}

// Gabung akun bawaan + akun kas/bank tambahan + akun tambahan pengguna
export function allAccounts(settings) {
  const map = new Map(DEFAULT_ACCOUNTS.map((a) => [a.code, a]));
  (settings?.cashAccounts || DEFAULT_CASH_ACCOUNTS).forEach((c) => {
    map.set(c.code, { ...(map.get(c.code) || {}), code: c.code, name: c.name, type: "aset", cash: true, kind: c.kind, system: map.get(c.code)?.system });
  });
  (settings?.customAccounts || []).forEach((a) => { if (a?.code && !map.has(a.code)) map.set(a.code, { ...a }); });
  // Nama akun yang diubah pengguna (kode tetap). Akun kas/bank diubah lewat daftar Kas & Bank.
  Object.entries(settings?.nameOverrides || {}).forEach(([code, name]) => {
    const a = map.get(code);
    if (a && !a.cash && String(name || "").trim()) map.set(code, { ...a, name: String(name).trim() });
  });
  return [...map.values()].sort((a, b) => a.code.localeCompare(b.code));
}

// Akun kas/bank yang dipakai sebuah pembayaran: pilihan manual (accountId) > Tunai ke kas > bank sesuai jenis faktur
// (PPN -> rekening PT, Non-PPN -> rekening owner). Aturan yang sama dipakai jurnal otomatis.
export function resolveCashAccount(cashAccounts, { accountId, method, taxType } = {}) {
  const hit = (cashAccounts || []).find((c) => c.id === accountId);
  if (hit) return hit;
  if (method === "Tunai") return cashAccounts.find((c) => c.kind === "kas") || cashAccounts[0];
  const g = taxType && taxType !== "none" ? "ppn" : "nonppn";
  return cashAccounts.find((c) => c.kind === "bank" && c.group === g) || cashAccounts.find((c) => c.kind === "bank") || cashAccounts[0];
}
