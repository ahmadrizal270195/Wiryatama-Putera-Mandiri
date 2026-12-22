import React, { useEffect, useMemo, useRef, useState } from "react";
import { Eyebrow, Card, Badge, Button, Modal, Field, TextInput, Select, ResponsiveTable } from "../components/UIComponents";
import { loadKey, loadListStrict, saveList } from "../storage";
import { computeBill } from "../billing";
import { settledAmount, potonganOf } from "../paymentDeductions";
import { diskonDPP } from "../billing";
import { disposalValue, PREPAID_CATEGORY } from "../expenseRules";
import { AC, ACCOUNT_TYPES, DEFAULT_CASH_ACCOUNTS, withAccountingDefaults, allAccounts, normalSide, typeOf } from "../accounting/coa";
import { buildJournals, accountBalances } from "../accounting/journal";
import CashRecon from "./AccountingRecon";
import { Ledger, TrialBalance, BalanceSheet, CashFlow } from "./AccountingReports";

export const ACCOUNTING_KEY = "erp-accounting";
// Konfigurasi akuntansi disimpan sebagai daftar berisi satu item (id "config") lewat jalur penyimpanan yang
// sama dengan data lain, karena dokumen format lama (erp_data) sudah terkunci untuk tulis setelah migrasi.
const CONFIG_ID = "config";
const stripId = (it) => { const { id, ...rest } = it || {}; return rest; };
const TYPE_LABEL = { penjualan: "Penjualan", retur_jual: "Retur Jual", terima: "Terima Bayar", dp: "DP Pelanggan", pembelian: "Pembelian", retur_beli: "Retur Beli", bayar: "Bayar Supplier", biaya: "Biaya", amortisasi: "Amortisasi", pemusnahan: "Pemusnahan", opname: "Opname Stok", setor_pajak: "Setor PPN", kompensasi_ppn: "Kompensasi PPN", manual: "Manual", saldo_awal: "Saldo Awal" };

export default function AccountingModule(props) {
  const { batches, arOutstanding, apOutstanding, totalStockValue, invoices, pInvoices, paymentsIn, paymentsOut, expenses, disposals, returns, pReturns, sos, customers, suppliers,
    invoiceProfit, invoiceDPAmount, invoiceReturnedAmount, findName, fmtIDR, fmtDate, todayISO, notify, uid, COLOR, pnlView, companyName } = props;
  const [settings, setSettings] = useState(null);
  const [tab, setTab] = useState(pnlView ? "pnl" : "akun");
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false); // gagal baca -> simpan dikunci supaya data lama tidak tertimpa
  const prevList = useRef([]);
  const [statements, setStatements] = useState([]); // mutasi bank hasil impor (item "bs:..." di daftar yang sama dengan konfigurasi)
  const statementsRef = useRef([]);

  useEffect(() => {
    (async () => {
      try {
        const list = await loadListStrict(ACCOUNTING_KEY); // melempar error kalau gagal baca (tidak diam-diam kosong)
        const arr = Array.isArray(list) ? list : [];
        prevList.current = arr;
        statementsRef.current = arr.filter((x) => x && typeof x.id === "string" && x.id.startsWith("bs:"));
        setStatements(statementsRef.current);
        const item = arr.find((x) => x && x.id === CONFIG_ID);
        if (item) { setSettings(withAccountingDefaults(stripId(item))); return; }
        // Cadangan: data lama yang mungkin tersimpan di format lama (objek tunggal)
        const legacy = Array.isArray(list) ? await loadKey(ACCOUNTING_KEY) : list;
        setSettings(withAccountingDefaults(legacy && typeof legacy === "object" && !Array.isArray(legacy) ? legacy : {}));
      } catch (e) {
        console.error("Gagal memuat pengaturan akuntansi:", e);
        setLoadError(true); setSettings(withAccountingDefaults({}));
      }
    })();
  }, []);

  async function persist(next, okMsg) {
    if (loadError) { notify("Data akuntansi gagal dimuat, penyimpanan dikunci. Muat ulang halaman dulu.", "danger"); return false; }
    setBusy(true);
    try {
      const nextList = [{ id: CONFIG_ID, ...next }, ...statementsRef.current];
      const ok = await saveList(ACCOUNTING_KEY, prevList.current, nextList);
      if (ok === false) throw new Error("gagal");
      prevList.current = nextList;
      setSettings(next); if (okMsg) notify(okMsg);
      return true;
    } catch (_) { notify("Gagal menyimpan pengaturan akuntansi", "danger"); return false; }
    finally { setBusy(false); }
  }

  async function saveStatements(items, okMsg) {
    if (loadError) { notify("Data akuntansi gagal dimuat, penyimpanan dikunci. Muat ulang halaman dulu.", "danger"); return false; }
    setBusy(true);
    try {
      const nextList = [{ id: CONFIG_ID, ...settings }, ...items];
      const ok = await saveList(ACCOUNTING_KEY, prevList.current, nextList);
      if (ok === false) throw new Error("gagal");
      prevList.current = nextList; statementsRef.current = items;
      setStatements(items); if (okMsg) notify(okMsg);
      return true;
    } catch (_) { notify("Gagal menyimpan mutasi bank", "danger"); return false; }
    finally { setBusy(false); }
  }

  const accounts = useMemo(() => allAccounts(settings || {}), [settings]);
  const accName = (code) => accounts.find((a) => a.code === code)?.name || code;
  const cashAccounts = settings?.cashAccounts?.length ? settings.cashAccounts : DEFAULT_CASH_ACCOUNTS;

  const { entries, problems } = useMemo(() => {
    if (!settings) return { entries: [], problems: [] };
    const h = { today: todayISO(), computeBill, diskonDPP, settledAmount, potonganOf, disposalValue, prepaidCategory: PREPAID_CATEGORY, invoiceProfit, invoiceDPAmount, invoiceReturnedAmount,
      nameOf: (kind, id) => (id ? findName(kind === "customer" ? customers : suppliers, id) : "") };
    return buildJournals({ batches, invoices, pInvoices, paymentsIn, paymentsOut, expenses, disposals, returns, pReturns, sos }, h, settings);
  }, [settings, batches, invoices, pInvoices, paymentsIn, paymentsOut, expenses, disposals, returns, pReturns, sos, customers, suppliers]);
  const balances = useMemo(() => accountBalances(entries), [entries]);
  const signed = (acc) => { const b = balances[acc.code] || 0; return normalSide(acc) === "D" ? b : -b; };

  if (!settings) return <div className="text-sm py-6" style={{ color: COLOR.inkSoft }}>Memuat pengaturan akuntansi...</div>;
  const ready = !!settings.startDate;
  // Urutan tab menu Keuangan. Laba Rugi (operasional) dikirim dari KeuanganModule lewat pnlView.
  const TABS = [["akun", "Daftar Akun"], ["saldo", "Saldo Awal"], ["jurnal", "Jurnal"], ["kas", "Kas & Bank"], ["pajak", "Pajak PPN"], ["kontrol", "Kontrol"], ["buku", "Buku Besar"], ["nsaldo", "Neraca Saldo"], ["neraca", "Neraca"],
    ...(pnlView ? [["pnl", "Laba Rugi"]] : []), ["aruskas", "Arus Kas"], ["atur", "Pengaturan"]];
  const needsStart = ["saldo", "jurnal", "kas", "pajak", "kontrol", "buku", "nsaldo", "neraca", "aruskas"].includes(tab);

  return (
    <div>
      {loadError && (
        <Card colorConfig={COLOR} className="mb-4">
          <div className="text-sm font-semibold" style={{ color: COLOR.danger }}>Data akuntansi gagal dimuat (koneksi atau izin). Penyimpanan dikunci supaya data yang sudah ada tidak tertimpa. Muat ulang halaman, dan hubungi admin kalau tetap muncul.</div>
        </Card>
      )}
      <div className="flex gap-1 mb-4 flex-wrap">
        {TABS.map(([id, label]) => (
          <button key={id} onClick={() => setTab(id)} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer border"
            style={{ borderColor: COLOR.border, background: tab === id ? COLOR.accent || COLOR.primary : "transparent", color: tab === id ? "#fff" : COLOR.ink }}>{label}</button>
        ))}
      </div>

      {!ready && needsStart && (
        <Card colorConfig={COLOR} className="mb-4">
          <div className="text-sm" style={{ color: COLOR.warn }}>Pembukuan belum dimulai. Buka tab <b>Pengaturan</b>, isi tanggal mulai pembukuan, lalu isi <b>Saldo Awal</b>.</div>
        </Card>
      )}

      {tab === "atur" && <Settings {...{ settings, persist, busy, COLOR, uid, notify, cashAccounts }} />}
      {tab === "akun" && <Accounts {...{ settings, persist, accounts, signed, fmtIDR, COLOR, notify, busy }} />}
      {tab === "saldo" && ready && <Opening {...{ settings, persist, accounts, entries, fmtIDR, COLOR, busy, fmtDate }} />}
      {tab === "kas" && ready && <CashBank {...{ cashAccounts, accounts, signed, balances, entries, settings, persist, busy, notify, uid, statements, saveStatements, todayISO, fmtIDR, fmtDate, COLOR }} />}
      {tab === "pajak" && ready && <TaxPPN {...{ entries, settings, persist, cashAccounts, accName, fmtIDR, fmtDate, todayISO, uid, notify, COLOR, busy }} />}
      {tab === "kontrol" && ready && <Controls {...{ entries, balances, settings, persist, accounts, accName, arOutstanding, apOutstanding, totalStockValue, fmtIDR, fmtDate, todayISO, notify, COLOR, busy }} />}
      {tab === "buku" && ready && <Ledger {...{ entries, accounts, settings, fmtIDR, fmtDate, todayISO, COLOR, companyName }} />}
      {tab === "nsaldo" && ready && <TrialBalance {...{ entries, accounts, fmtIDR, fmtDate, todayISO, COLOR, companyName }} />}
      {tab === "neraca" && ready && <BalanceSheet {...{ entries, accounts, fmtIDR, fmtDate, todayISO, COLOR, companyName }} />}
      {tab === "pnl" && pnlView}
      {tab === "aruskas" && ready && <CashFlow {...{ entries, accounts, settings, fmtIDR, fmtDate, todayISO, COLOR, companyName }} />}
      {tab === "jurnal" && ready && <Journal {...{ entries, problems, settings, persist, accounts, accName, fmtIDR, fmtDate, todayISO, uid, notify, COLOR, busy }} />}
    </div>
  );
}

function Settings({ settings, persist, busy, COLOR, uid, notify, cashAccounts }) {
  const [start, setStart] = useState(settings.startDate || "");
  const [cash, setCash] = useState(cashAccounts);
  const nextCode = (kind) => {
    const base = kind === "kas" ? 1100 : 1200;
    let n = base; const used = new Set(cash.map((c) => c.code));
    while (used.has(`1-${n}`)) n++;
    return `1-${n}`;
  };
  function save() {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) return notify("Isi tanggal mulai pembukuan", "danger");
    if (cash.some((c) => !c.name.trim())) return notify("Nama kas / bank tidak boleh kosong", "danger");
    persist({ ...settings, startDate: start, cashAccounts: cash.map((c) => ({ ...c, name: c.name.trim() })) }, "Pengaturan akuntansi disimpan");
  }
  return (
    <Card colorConfig={COLOR}>
      <Field label="Tanggal mulai pembukuan" colorConfig={COLOR}>
        <div className="w-48"><TextInput type="date" value={start} onChange={(e) => setStart(e.target.value)} colorConfig={COLOR} /></div>
        <p className="text-[11px] mt-1" style={{ color: COLOR.inkSoft }}>Transaksi bertanggal sebelum ini dianggap sudah termasuk di Saldo Awal. Biasanya awal bulan atau awal tahun. Mengubahnya akan mengubah semua jurnal otomatis, jadi tentukan bersama akuntan.</p>
      </Field>
      <div className="text-xs font-medium mb-2 mt-4" style={{ color: COLOR.inkSoft }}>Kas & rekening bank</div>
      {cash.map((c) => (
        <div key={c.id} className="flex gap-2 items-center mb-2">
          <div className="w-20 text-xs tabular-nums" style={{ color: COLOR.inkSoft }}>{c.code}</div>
          <div className="flex-1"><TextInput value={c.name} onChange={(e) => setCash(cash.map((x) => (x.id === c.id ? { ...x, name: e.target.value } : x)))} colorConfig={COLOR} /></div>
          {c.kind === "bank" ? (
            <div className="w-40">
              <Select value={c.group || ""} onChange={(e) => setCash(cash.map((x) => (x.id === c.id ? { ...x, group: e.target.value || undefined } : x)))} colorConfig={COLOR}>
                <option value="">Manual saja</option>
                <option value="ppn">Faktur PPN</option>
                <option value="nonppn">Faktur Non-PPN</option>
              </Select>
            </div>
          ) : <Badge tone="neutral" colorConfig={COLOR}>Kas</Badge>}
        </div>
      ))}
      <div className="flex gap-2 mb-4">
        <Button variant="secondary" colorConfig={COLOR} onClick={() => setCash([...cash, { id: uid(), code: nextCode("bank"), name: "Bank Baru", kind: "bank" }])}>+ Rekening bank</Button>
        <Button variant="secondary" colorConfig={COLOR} onClick={() => setCash([...cash, { id: uid(), code: nextCode("kas"), name: "Kas Baru", kind: "kas" }])}>+ Kas</Button>
      </div>
      <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>Pembayaran "Tunai" masuk ke kas pertama. Pembayaran lain (transfer, giro) masuk ke rekening yang dipilih di kolom kanan sesuai jenis faktur: faktur PPN ke rekening PT, faktur Non-PPN ke rekening owner. Biaya operasional dicatat keluar dari rekening Faktur PPN. Pemindahan antar rekening dicatat lewat Jurnal Manual.</p>
      <Button onClick={save} disabled={busy} colorConfig={COLOR}>Simpan</Button>
    </Card>
  );
}

function Accounts({ settings, persist, accounts, signed, fmtIDR, COLOR, notify, busy }) {
  const [modal, setModal] = useState(false);
  const [f, setF] = useState({ code: "", name: "", type: "beban", contra: false });
  const [ren, setRen] = useState(null); // { code, name, cash } = ubah nama akun
  async function rename() {
    const name = (ren.name || "").trim();
    if (!name) return notify("Nama akun tidak boleh kosong", "danger");
    const next = ren.cash
      ? { ...settings, cashAccounts: (settings.cashAccounts || []).map((c) => (c.code === ren.code ? { ...c, name } : c)) }
      : { ...settings, nameOverrides: { ...(settings.nameOverrides || {}), [ren.code]: name } };
    if (await persist(next, "Nama akun diubah")) setRen(null);
  }
  async function add() {
    const code = f.code.trim();
    if (!/^\d-\d{4}$/.test(code)) return notify("Kode akun format X-XXXX, contoh 6-2100", "danger");
    if (!f.name.trim()) return notify("Nama akun wajib diisi", "danger");
    if (accounts.some((a) => a.code === code)) return notify("Kode akun sudah dipakai", "danger");
    if (await persist({ ...settings, customAccounts: [...(settings.customAccounts || []), { code, name: f.name.trim(), type: f.type, contra: !!f.contra }] }, "Akun ditambahkan")) setModal(false);
  }
  return (
    <div>
      <div className="flex justify-between items-center mb-3">
        <div className="text-xs" style={{ color: COLOR.inkSoft }}>Akun bawaan dipakai jurnal otomatis, jadi tidak bisa dihapus, tetapi namanya bisa diubah.</div>
        <Button onClick={() => { setF({ code: "", name: "", type: "beban", contra: false }); setModal(true); }} colorConfig={COLOR}>+ Tambah akun</Button>
      </div>
      <ResponsiveTable minWidth={560} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>{["Kode", "Nama akun", "Tipe", "Saldo normal", "Saldo sekarang", ""].map((h) => <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
        <tbody>
          {accounts.map((a) => (
            <tr key={a.code} style={{ borderTop: `1px solid ${COLOR.border}` }}>
              <td className="px-4 py-2 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{a.code}</td>
              <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{a.name}{a.contra ? " (kontra)" : ""}</td>
              <td className="px-4 py-2 text-xs" style={{ color: COLOR.inkSoft }}>{typeOf(a.type)?.label}</td>
              <td className="px-4 py-2 text-xs" style={{ color: COLOR.inkSoft }}>{normalSide(a) === "D" ? "Debit" : "Kredit"}</td>
              <td className="px-4 py-2 tabular-nums text-right text-sm" style={{ color: COLOR.ink }}>{fmtIDR(signed(a))}</td>
              <td className="px-4 py-2 text-right whitespace-nowrap"><button type="button" onClick={() => setRen({ code: a.code, name: a.name, cash: !!a.cash })} className="text-xs font-semibold cursor-pointer hover:underline" style={{ color: COLOR.accent || COLOR.primary }}>Ubah nama</button></td>
            </tr>
          ))}
        </tbody>
      </ResponsiveTable>
      {ren && (
        <Modal title={`Ubah Nama Akun ${ren.code}`} onClose={() => setRen(null)} colorConfig={COLOR}>
          <Field label="Nama akun" colorConfig={COLOR}><TextInput value={ren.name} onChange={(e) => setRen({ ...ren, name: e.target.value })} colorConfig={COLOR} /></Field>
          <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>Hanya nama yang berubah. Kode dan seluruh jurnal tetap, jadi tidak ada angka yang bergeser.</p>
          <Button onClick={rename} disabled={busy} className="w-full justify-center" colorConfig={COLOR}>Simpan</Button>
        </Modal>
      )}
      {modal && (
        <Modal title="Tambah Akun" onClose={() => setModal(false)} colorConfig={COLOR}>
          <Field label="Kode (X-XXXX)" colorConfig={COLOR}><TextInput value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="6-2100" colorConfig={COLOR} /></Field>
          <Field label="Nama akun" colorConfig={COLOR}><TextInput value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} colorConfig={COLOR} /></Field>
          <Field label="Tipe" colorConfig={COLOR}><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} colorConfig={COLOR}>{ACCOUNT_TYPES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}</Select></Field>
          <label className="text-xs flex gap-2 items-center mb-3" style={{ color: COLOR.ink }}><input type="checkbox" checked={f.contra} onChange={(e) => setF({ ...f, contra: e.target.checked })} /> Akun kontra (saldo normal berlawanan dengan tipenya)</label>
          <Button onClick={add} disabled={busy} className="w-full justify-center" colorConfig={COLOR}>Simpan</Button>
        </Modal>
      )}
    </div>
  );
}

function Opening({ settings, persist, accounts, entries, fmtIDR, COLOR, busy, fmtDate }) {
  const [vals, setVals] = useState(() => Object.fromEntries(Object.entries(settings.opening || {}).map(([k, v]) => [k, String(v)])));
  const list = accounts.filter((a) => a.code !== "3-2000");
  const sum = (side) => list.reduce((s, a) => { const v = Number(vals[a.code]) || 0; const debit = (normalSide(a) === "D") === (v > 0); return s + (debit === (side === "D") ? Math.abs(v) : 0); }, 0);
  const D = sum("D"), K = sum("K");
  const plug = D - K; // positif = kredit ke Saldo Laba Ditahan
  function save() {
    const opening = {};
    Object.entries(vals).forEach(([k, v]) => { const n = Number(v); if (Number.isFinite(n) && Math.abs(n) > 0.004) opening[k] = n; });
    persist({ ...settings, opening }, "Saldo awal disimpan");
  }
  return (
    <div>
      <Card colorConfig={COLOR} className="mb-3 !p-3">
        <div className="text-xs" style={{ color: COLOR.inkSoft }}>Isi saldo per <b>{fmtDate(settings.startDate)}</b> sesuai sisi normal akun: aset di debit, hutang dan modal di kredit. Ambil dari neraca terakhir atau dari akuntan. Perkiraan: kas dan bank dari saldo rekening, piutang dari tab Piutang, persediaan dari laporan Nilai Stok, hutang dari tab Hutang. Selisih otomatis masuk ke <b>Saldo Laba Ditahan</b>.</div>
      </Card>
      <ResponsiveTable minWidth={520} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>{["Kode", "Akun", "Saldo normal", "Saldo awal (Rp)"].map((h) => <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
        <tbody>
          {list.filter((a) => ["aset", "liabilitas", "ekuitas"].includes(a.type)).map((a) => (
            <tr key={a.code} style={{ borderTop: `1px solid ${COLOR.border}` }}>
              <td className="px-4 py-1.5 tabular-nums text-xs" style={{ color: COLOR.inkSoft }}>{a.code}</td>
              <td className="px-4 py-1.5 text-sm" style={{ color: COLOR.ink }}>{a.name}</td>
              <td className="px-4 py-1.5 text-xs" style={{ color: COLOR.inkSoft }}>{normalSide(a) === "D" ? "Debit" : "Kredit"}</td>
              <td className="px-4 py-1.5 w-52"><TextInput type="number" value={vals[a.code] ?? ""} onChange={(e) => setVals({ ...vals, [a.code]: e.target.value })} colorConfig={COLOR} /></td>
            </tr>
          ))}
        </tbody>
      </ResponsiveTable>
      <div className="text-xs mt-3 tabular-nums" style={{ color: COLOR.inkSoft }}>Total debit {fmtIDR(D)} · total kredit {fmtIDR(K)} · penyeimbang Saldo Laba Ditahan {fmtIDR(Math.abs(plug))} ({plug > 0 ? "kredit" : "debit"})</div>
      <div className="mt-3"><Button onClick={save} disabled={busy} colorConfig={COLOR}>Simpan Saldo Awal</Button></div>
    </div>
  );
}

function CashBank(props) {
  const [sub, setSub] = useState("saldo");
  const { COLOR } = props;
  return (
    <div>
      <div className="flex gap-1 mb-4">
        {[["saldo", "Saldo"], ["rekon", "Rekonsiliasi"]].map(([id, label]) => (
          <button key={id} onClick={() => setSub(id)} className="px-3 py-1 rounded-md text-xs font-medium cursor-pointer border"
            style={{ borderColor: COLOR.border, background: sub === id ? COLOR.accent || COLOR.primary : "transparent", color: sub === id ? "#fff" : COLOR.ink }}>{label}</button>
        ))}
      </div>
      {sub === "saldo" ? <CashBalances {...props} /> : <CashRecon {...props} />}
    </div>
  );
}

function CashBalances({ cashAccounts, accounts, signed, fmtIDR, COLOR }) {
  const rows = cashAccounts.map((c) => ({ c, acc: accounts.find((a) => a.code === c.code) })).filter((r) => r.acc);
  const total = rows.reduce((s, r) => s + signed(r.acc), 0);
  return (
    <div>
      <ResponsiveTable minWidth={420} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>{["Kode", "Kas / Bank", "Jenis", "Saldo menurut pembukuan"].map((h) => <th key={h} className="text-left px-4 py-2 font-medium text-xs uppercase tracking-wide" style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
        <tbody>
          {rows.map(({ c, acc }) => (
            <tr key={c.code} style={{ borderTop: `1px solid ${COLOR.border}` }}>
              <td className="px-4 py-2 text-xs tabular-nums" style={{ color: COLOR.inkSoft }}>{c.code}</td>
              <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{c.name}</td>
              <td className="px-4 py-2 text-xs" style={{ color: COLOR.inkSoft }}>{c.kind === "kas" ? "Kas" : "Bank"}</td>
              <td className="px-4 py-2 text-right tabular-nums font-medium" style={{ color: signed(acc) < 0 ? COLOR.danger : COLOR.ink }}>{fmtIDR(signed(acc))}</td>
            </tr>
          ))}
          <tr style={{ borderTop: `2px solid ${COLOR.border}` }}><td colSpan={3} className="px-4 py-2 text-sm font-semibold text-right" style={{ color: COLOR.ink }}>Total kas & bank</td><td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(total)}</td></tr>
        </tbody>
      </ResponsiveTable>
      <p className="text-[11px] mt-3" style={{ color: COLOR.inkSoft }}>Saldo ini hasil hitungan dari Saldo Awal + transaksi. Cocokkan dengan rekening koran / uang fisik. Kalau berbeda, biasanya ada transaksi yang belum dicatat (setoran, transfer antar rekening, biaya bank), yang bisa dicatat lewat Jurnal Manual. Saldo negatif berarti pencatatan keluar lebih besar dari saldo awal plus penerimaan.</p>
    </div>
  );
}

// ---------------- PAJAK PPN: ringkasan bulanan + catat setoran ----------------
function TaxPPN({ entries, settings, persist, cashAccounts, fmtIDR, fmtDate, todayISO, uid, notify, COLOR, busy }) {
  const [modal, setModal] = useState(null);
  const banks = cashAccounts.filter((c) => c.kind === "bank");
  const months = {};
  const row = (m) => (months[m] = months[m] || { keluaran: 0, masukan: 0, setor: 0 });
  entries.forEach((e) => {
    if (e.type === "kompensasi_ppn") return;
    const m = e.date.slice(0, 7);
    e.lines.forEach((l) => {
      if (l.code === AC.PPN_KELUARAN) {
        if (e.type === "setor_pajak") row(m).setor += l.debit; else if (e.type !== "saldo_awal") row(m).keluaran += l.credit - l.debit;
      }
      if (l.code === AC.PPN_MASUKAN && e.type !== "saldo_awal") row(m).masukan += l.debit - l.credit;
    });
  });
  const list = Object.keys(months).sort().reverse();
  const bal = entries.reduce((s, e) => s + e.lines.filter((l) => l.code === AC.PPN_KELUARAN).reduce((t, l) => t + l.credit - l.debit, 0), 0);
  const payments = (settings.taxPayments || []).slice().sort((a, b) => b.date.localeCompare(a.date));

  async function save() {
    const amount = Number(modal.amount);
    if (!modal.date || modal.date < settings.startDate) return notify("Tanggal harus di atau setelah tanggal mulai pembukuan", "danger");
    if (!(amount > 0)) return notify("Jumlah setoran harus lebih dari 0", "danger");
    const item = { id: uid(), date: modal.date, amount, accountId: modal.accountId || "", note: modal.note.trim() };
    if (await persist({ ...settings, taxPayments: [...(settings.taxPayments || []), item] }, "Setoran PPN dicatat")) setModal(null);
  }
  async function del(t) {
    if (!confirm(`Hapus setoran PPN ${fmtIDR(t.amount)} tanggal ${fmtDate(t.date)}?`)) return;
    persist({ ...settings, taxPayments: (settings.taxPayments || []).filter((x) => x.id !== t.id) }, "Setoran PPN dihapus");
  }
  const th = "px-4 py-2 font-medium text-xs uppercase tracking-wide";
  return (
    <div>
      <Card colorConfig={COLOR} className="mb-3 !p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-xs" style={{ color: COLOR.inkSoft }}>Saldo PPN yang masih harus disetor (setelah dikurangi PPN Masukan bulan yang sudah lewat)</div>
            <div className="text-xl font-extrabold tabular-nums" style={{ color: bal >= 0 ? COLOR.ink : COLOR.good }}>{fmtIDR(Math.abs(bal))} <span className="text-xs font-medium" style={{ color: COLOR.inkSoft }}>{bal >= 0 ? "kurang bayar" : "lebih bayar"}</span></div>
          </div>
          <Button onClick={() => setModal({ date: todayISO(), amount: "", accountId: "", note: "" })} colorConfig={COLOR}>+ Catat setoran PPN</Button>
        </div>
        <p className="text-[11px] mt-2" style={{ color: COLOR.inkSoft }}>PPN Masukan tiap bulan yang sudah berakhir dikompensasikan otomatis ke PPN Keluaran (jurnal "Kompensasi PPN"). Setoran ke kas negara dicatat di sini, bukan di Biaya Operasional, supaya tidak masuk beban di Laba Rugi.</p>
      </Card>
      <ResponsiveTable minWidth={600} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>{["Bulan", "PPN Keluaran", "PPN Masukan", "Kurang / (lebih) bayar", "Disetor"].map((h, i) => <th key={i} className={`${th} ${i ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
        <tbody>
          {list.map((m) => { const r = months[m]; const net = r.keluaran - r.masukan; return (
            <tr key={m} style={{ borderTop: `1px solid ${COLOR.border}` }}>
              <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{m}</td>
              <td className="px-4 py-2 text-sm tabular-nums text-right" style={{ color: COLOR.ink }}>{fmtIDR(r.keluaran)}</td>
              <td className="px-4 py-2 text-sm tabular-nums text-right" style={{ color: COLOR.ink }}>{fmtIDR(r.masukan)}</td>
              <td className="px-4 py-2 text-sm tabular-nums text-right font-semibold" style={{ color: COLOR.ink }}>{net >= 0 ? fmtIDR(net) : `(${fmtIDR(-net)})`}</td>
              <td className="px-4 py-2 text-sm tabular-nums text-right" style={{ color: COLOR.ink }}>{fmtIDR(r.setor)}</td>
            </tr>); })}
          {list.length === 0 && <tr><td colSpan={5} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Belum ada transaksi ber-PPN.</td></tr>}
        </tbody>
      </ResponsiveTable>
      {payments.length > 0 && (
        <div className="mt-4">
          <div className="text-xs font-semibold mb-1" style={{ color: COLOR.inkSoft }}>Riwayat setoran</div>
          {payments.map((t) => (
            <div key={t.id} className="flex justify-between items-center text-sm py-1.5 border-t" style={{ borderColor: COLOR.border, color: COLOR.ink }}>
              <span>{fmtDate(t.date)} · {cashAccounts.find((c) => c.id === t.accountId)?.name || "Otomatis (rekening PT)"}{t.note ? ` · ${t.note}` : ""}</span>
              <span className="tabular-nums">{fmtIDR(t.amount)} <button className="ml-2 text-xs cursor-pointer" style={{ color: COLOR.danger }} onClick={() => del(t)}>Hapus</button></span>
            </div>
          ))}
        </div>
      )}
      {modal && (
        <Modal title="Catat Setoran PPN" onClose={() => setModal(null)} colorConfig={COLOR}>
          <Field label="Tanggal bayar" colorConfig={COLOR}><TextInput type="date" value={modal.date} onChange={(e) => setModal({ ...modal, date: e.target.value })} colorConfig={COLOR} /></Field>
          <Field label="Jumlah disetor (Rp)" colorConfig={COLOR}><TextInput type="number" value={modal.amount} onChange={(e) => setModal({ ...modal, amount: e.target.value })} colorConfig={COLOR} /></Field>
          <Field label="Dibayar dari rekening" colorConfig={COLOR}>
            <Select value={modal.accountId} onChange={(e) => setModal({ ...modal, accountId: e.target.value })} colorConfig={COLOR}>
              <option value="">Otomatis: rekening PT</option>
              {cashAccounts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Catatan (opsional)" colorConfig={COLOR}><TextInput value={modal.note} onChange={(e) => setModal({ ...modal, note: e.target.value })} placeholder="Contoh: SPT Masa PPN November 2026" colorConfig={COLOR} /></Field>
          <Button onClick={save} disabled={busy} className="w-full justify-center mt-2" colorConfig={COLOR}>Simpan</Button>
        </Modal>
      )}
    </div>
  );
}

// ---------------- KONTROL: cek kesesuaian buku besar vs data operasional + tutup buku ----------------
const lastDayISO = (ym) => { const [y, m] = ym.split("-").map(Number); return `${ym}-${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, "0")}`; };
function Controls({ entries, balances, settings, persist, accounts, accName, arOutstanding, apOutstanding, totalStockValue, fmtIDR, fmtDate, todayISO, notify, COLOR, busy }) {
  const [ym, setYm] = useState(todayISO().slice(0, 7));
  const bal = (code, side) => (side === "D" ? 1 : -1) * (balances[code] || 0);
  const checks = [
    { name: "Piutang Usaha", gl: bal(AC.PIUTANG, "D"), ops: Number(arOutstanding) || 0, src: "Total piutang di menu Piutang", hint: "Selisih biasanya = Saldo Awal Piutang yang belum diisi." },
    { name: "Hutang Usaha", gl: bal(AC.HUTANG, "K"), ops: Number(apOutstanding) || 0, src: "Total hutang di menu Hutang", hint: "Selisih biasanya = Saldo Awal Hutang yang belum diisi." },
    { name: "Persediaan", gl: bal(AC.PERSEDIAAN, "D"), ops: Number(totalStockValue) || 0, src: "Nilai stok (qty x harga pokok batch) di menu Stok", hint: "Selisih bisa dari Saldo Awal Persediaan, stok awal (opname awal), barang diterima tapi belum difakturkan, atau retur." },
  ].map((c) => ({ ...c, diff: c.gl - c.ops }));

  // Tutup buku: simpan foto saldo semua akun pada tanggal tutup, lalu bandingkan dengan hasil jurnal saat ini
  const closing = settings.closing || null;
  const changes = useMemo(() => {
    if (!closing) return [];
    const now = accountBalances(entries, null, closing.date);
    const codes = new Set([...Object.keys(now), ...Object.keys(closing.balances || {})]);
    return [...codes].map((code) => ({ code, was: (closing.balances || {})[code] || 0, now: now[code] || 0 })).filter((r) => Math.abs(r.now - r.was) >= 1);
  }, [closing, entries]);

  async function closeBooks() {
    const date = lastDayISO(ym);
    if (date >= todayISO()) return notify("Bulan yang ditutup harus sudah berakhir", "danger");
    if (date < settings.startDate) return notify("Bulan itu sebelum tanggal mulai pembukuan", "danger");
    if (!confirm(`Tutup buku sampai ${fmtDate(date)}? Saldo semua akun pada tanggal itu disimpan sebagai acuan. Jika nanti ada transaksi bertanggal sebelum itu yang diubah, sistem akan memberi peringatan.`)) return;
    const snap = accountBalances(entries, null, date);
    await persist({ ...settings, closing: { date, closedAt: todayISO(), balances: snap } }, "Buku ditutup");
  }
  async function reopen() { if (confirm("Buka kembali tutup buku?")) persist({ ...settings, closing: null }, "Tutup buku dibuka"); }
  const th = "px-4 py-2 font-medium text-xs uppercase tracking-wide";
  return (
    <div>
      <Card colorConfig={COLOR} className="mb-4">
        <div className="text-sm font-semibold mb-1" style={{ color: COLOR.ink }}>Cek kesesuaian buku besar dengan data operasional</div>
        <p className="text-[11px] mb-2" style={{ color: COLOR.inkSoft }}>Per hari ini. Kalau kedua angka sama, pencatatan jurnal dan data transaksi konsisten.</p>
        <ResponsiveTable minWidth={620} colorConfig={COLOR}>
          <thead><tr style={{ background: COLOR.primarySoft }}>{["Akun", "Buku besar", "Data operasional", "Selisih", ""].map((h, i) => <th key={i} className={`${th} ${i && i < 4 ? "text-right" : "text-left"}`} style={{ color: COLOR.inkSoft }}>{h}</th>)}</tr></thead>
          <tbody>
            {checks.map((c) => (
              <tr key={c.name} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{c.name}<div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{c.src}</div></td>
                <td className="px-4 py-2 text-sm tabular-nums text-right" style={{ color: COLOR.ink }}>{fmtIDR(c.gl)}</td>
                <td className="px-4 py-2 text-sm tabular-nums text-right" style={{ color: COLOR.ink }}>{fmtIDR(c.ops)}</td>
                <td className="px-4 py-2 text-sm tabular-nums text-right font-semibold" style={{ color: Math.abs(c.diff) < 1 ? COLOR.good : COLOR.warn }}>{fmtIDR(c.diff)}</td>
                <td className="px-4 py-2 text-xs">{Math.abs(c.diff) < 1 ? <Badge tone="good" colorConfig={COLOR}>sesuai</Badge> : <span style={{ color: COLOR.inkSoft }}>{c.hint}</span>}</td>
              </tr>
            ))}
          </tbody>
        </ResponsiveTable>
      </Card>

      <Card colorConfig={COLOR}>
        <div className="text-sm font-semibold mb-1" style={{ color: COLOR.ink }}>Tutup buku bulanan</div>
        {closing ? (
          <div>
            <div className="text-sm mb-2" style={{ color: COLOR.ink }}>Buku sudah ditutup sampai <b>{fmtDate(closing.date)}</b> <span className="text-xs" style={{ color: COLOR.inkSoft }}>(ditutup {fmtDate(closing.closedAt)})</span></div>
            {changes.length === 0 ? <Badge tone="good" colorConfig={COLOR}>Tidak ada perubahan pada periode tertutup</Badge> : (
              <div className="mb-3">
                <div className="text-xs font-semibold mb-1" style={{ color: COLOR.danger }}>Ada transaksi periode tertutup yang berubah ({changes.length} akun):</div>
                {changes.map((r) => (
                  <div key={r.code} className="flex justify-between text-xs py-1 border-t tabular-nums" style={{ borderColor: COLOR.border, color: COLOR.ink }}>
                    <span>{r.code} {accName(r.code)}</span><span>{fmtIDR(r.was)} → {fmtIDR(r.now)}</span>
                  </div>
                ))}
                <p className="text-[11px] mt-1" style={{ color: COLOR.inkSoft }}>Cek transaksi yang diedit atau dihapus pada bulan tersebut. Jika perubahan memang disengaja dan sudah disetujui, tutup ulang buku untuk memperbarui acuan.</p>
              </div>
            )}
            <div className="flex gap-2 flex-wrap items-end">
              <Field label="Tutup ulang sampai bulan" colorConfig={COLOR}><TextInput type="month" value={ym} onChange={(e) => setYm(e.target.value)} colorConfig={COLOR} /></Field>
              <div className="pb-3 flex gap-2"><Button onClick={closeBooks} disabled={busy} colorConfig={COLOR}>Tutup ulang</Button><Button variant="secondary" onClick={reopen} disabled={busy} colorConfig={COLOR}>Buka tutup buku</Button></div>
            </div>
          </div>
        ) : (
          <div>
            <p className="text-[11px] mb-2" style={{ color: COLOR.inkSoft }}>Setelah laporan sebuah bulan final, tutup bukunya. Sistem menyimpan saldo semua akun pada akhir bulan itu dan memberi peringatan jika transaksi bulan tersebut diubah atau dihapus kemudian.</p>
            <div className="flex gap-2 flex-wrap items-end">
              <Field label="Tutup buku sampai bulan" colorConfig={COLOR}><TextInput type="month" value={ym} onChange={(e) => setYm(e.target.value)} colorConfig={COLOR} /></Field>
              <div className="pb-3"><Button onClick={closeBooks} disabled={busy} colorConfig={COLOR}>Tutup buku</Button></div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

function Journal({ entries, problems, settings, persist, accounts, accName, fmtIDR, fmtDate, todayISO, uid, notify, COLOR, busy }) {
  const [from, setFrom] = useState(settings.startDate);
  const [to, setTo] = useState(todayISO());
  const [type, setType] = useState("all");
  const [q, setQ] = useState("");
  const [modal, setModal] = useState(null);
  const shown = entries.filter((e) => e.date >= from && e.date <= to && (type === "all" || e.type === type)
    && (!q.trim() || `${e.ref} ${e.memo}`.toLowerCase().includes(q.trim().toLowerCase())));
  const tot = shown.reduce((t, e) => { e.lines.forEach((l) => { t.d += l.debit; t.k += l.credit; }); return t; }, { d: 0, k: 0 });

  const emptyForm = () => ({ id: null, date: todayISO(), ref: "", memo: "", lines: [{ code: "", debit: "", credit: "" }, { code: "", debit: "", credit: "" }] });
  const openEdit = (e) => setModal({ id: e.manualId, date: e.date, ref: e.ref === "Manual" ? "" : e.ref, memo: e.memo || "", lines: e.lines.map((l) => ({ code: l.code, debit: l.debit || "", credit: l.credit || "" })) });
  async function saveManual() {
    const lines = modal.lines.filter((l) => l.code || Number(l.debit) || Number(l.credit)).map((l) => ({ code: l.code, debit: Number(l.debit) || 0, credit: Number(l.credit) || 0 }));
    if (!modal.date || modal.date < settings.startDate) return notify("Tanggal harus di atau setelah tanggal mulai pembukuan", "danger");
    if (!modal.memo.trim()) return notify("Keterangan wajib diisi", "danger");
    if (lines.length < 2 || lines.some((l) => !l.code || (l.debit > 0) === (l.credit > 0))) return notify("Tiap baris harus punya akun dan salah satu: debit atau kredit", "danger");
    const d = lines.reduce((s, l) => s + l.debit, 0), k = lines.reduce((s, l) => s + l.credit, 0);
    if (Math.abs(d - k) >= 0.5) return notify(`Debit dan kredit belum sama (selisih ${fmtIDR(Math.abs(d - k))})`, "danger");
    const item = { id: modal.id || uid(), date: modal.date, ref: modal.ref.trim(), memo: modal.memo.trim(), lines };
    const manual = modal.id ? (settings.manual || []).map((m) => (m.id === modal.id ? item : m)) : [...(settings.manual || []), item];
    if (await persist({ ...settings, manual }, "Jurnal manual disimpan")) setModal(null);
  }
  async function delManual(e) {
    if (!confirm(`Hapus jurnal manual "${e.memo}"?`)) return;
    persist({ ...settings, manual: (settings.manual || []).filter((m) => m.id !== e.manualId) }, "Jurnal manual dihapus");
  }

  return (
    <div>
      {problems.length > 0 && (
        <Card colorConfig={COLOR} className="mb-3 !p-3">
          <div className="text-xs font-semibold mb-1" style={{ color: COLOR.warn }}>Perlu dicek ({problems.length}):</div>
          <ul className="text-xs space-y-0.5" style={{ color: COLOR.warn }}>{problems.slice(0, 8).map((p, i) => <li key={i}>• {p}</li>)}{problems.length > 8 && <li>… dan {problems.length - 8} lainnya</li>}</ul>
        </Card>
      )}
      <Card colorConfig={COLOR} className="mb-3 !p-3">
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 items-end">
          <Field label="Dari" colorConfig={COLOR}><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Sampai" colorConfig={COLOR}><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Jenis" colorConfig={COLOR}><Select value={type} onChange={(e) => setType(e.target.value)} colorConfig={COLOR}><option value="all">Semua</option>{Object.entries(TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</Select></Field>
          <Field label="Cari" colorConfig={COLOR}><TextInput value={q} onChange={(e) => setQ(e.target.value)} placeholder="No. dokumen / keterangan" colorConfig={COLOR} /></Field>
          <div className="pb-3"><Button onClick={() => setModal(emptyForm())} colorConfig={COLOR}>+ Jurnal manual</Button></div>
        </div>
      </Card>
      <div className="text-xs mb-2 tabular-nums" style={{ color: COLOR.inkSoft }}>{shown.length} jurnal · debit {fmtIDR(tot.d)} · kredit {fmtIDR(tot.k)} {Math.abs(tot.d - tot.k) < 1 ? <Badge tone="good" colorConfig={COLOR}>seimbang</Badge> : <Badge tone="danger" colorConfig={COLOR}>tidak seimbang</Badge>}</div>
      <ResponsiveTable minWidth={720} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>{["Tanggal", "Dokumen", "Akun", "Debit", "Kredit", ""].map((h, i) => <th key={i} className={`px-4 py-2 font-medium text-xs uppercase tracking-wide ${i === 3 || i === 4 ? "text-right" : "text-left"}`} style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
        <tbody>
          {shown.map((e) => (
            <React.Fragment key={e.id}>
              <tr style={{ borderTop: `1px solid ${COLOR.border}`, background: COLOR.primarySoft + "55" }}>
                <td className="px-4 py-1.5 text-xs tabular-nums" style={{ color: COLOR.inkSoft }}>{fmtDate(e.date)}</td>
                <td colSpan={4} className="px-4 py-1.5 text-xs" style={{ color: COLOR.ink }}><Badge tone="neutral" colorConfig={COLOR}>{TYPE_LABEL[e.type]}</Badge> <b>{e.ref}</b> {e.memo && <span style={{ color: COLOR.inkSoft }}>· {e.memo}</span>} {!e.balanced && <Badge tone="danger" colorConfig={COLOR}>tidak seimbang</Badge>}</td>
                <td className="px-4 py-1.5 text-right text-xs whitespace-nowrap">{e.type === "manual" && <><button className="cursor-pointer mr-2" style={{ color: COLOR.accent }} onClick={() => openEdit(e)}>Edit</button><button className="cursor-pointer" style={{ color: COLOR.danger }} onClick={() => delManual(e)}>Hapus</button></>}</td>
              </tr>
              {e.lines.map((l, i) => (
                <tr key={i}>
                  <td></td>
                  <td></td>
                  <td className="px-4 py-1 text-xs" style={{ color: COLOR.ink, paddingLeft: l.credit > 0 ? 36 : 16 }}>{l.code} {accName(l.code)}{l.note ? <span style={{ color: COLOR.inkSoft }}> · {l.note}</span> : null}</td>
                  <td className="px-4 py-1 text-xs tabular-nums text-right" style={{ color: COLOR.ink }}>{l.debit > 0 ? fmtIDR(l.debit) : ""}</td>
                  <td className="px-4 py-1 text-xs tabular-nums text-right" style={{ color: COLOR.ink }}>{l.credit > 0 ? fmtIDR(l.credit) : ""}</td>
                  <td></td>
                </tr>
              ))}
            </React.Fragment>
          ))}
          {shown.length === 0 && <tr><td colSpan={6} className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada jurnal pada pilihan ini.</td></tr>}
        </tbody>
      </ResponsiveTable>
      {modal && (
        <Modal title={modal.id ? "Edit Jurnal Manual" : "Jurnal Manual"} onClose={() => setModal(null)} wide colorConfig={COLOR}>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <Field label="Tanggal" colorConfig={COLOR}><TextInput type="date" value={modal.date} onChange={(e) => setModal({ ...modal, date: e.target.value })} colorConfig={COLOR} /></Field>
            <Field label="No. bukti (opsional)" colorConfig={COLOR}><TextInput value={modal.ref} onChange={(e) => setModal({ ...modal, ref: e.target.value })} colorConfig={COLOR} /></Field>
            <Field label="Keterangan" colorConfig={COLOR}><TextInput value={modal.memo} onChange={(e) => setModal({ ...modal, memo: e.target.value })} placeholder="Contoh: Setor PPN Oktober" colorConfig={COLOR} /></Field>
          </div>
          {modal.lines.map((l, i) => (
            <div key={i} className="grid grid-cols-12 gap-2 mb-2 items-center">
              <div className="col-span-6"><Select value={l.code} onChange={(e) => setModal({ ...modal, lines: modal.lines.map((x, j) => (j === i ? { ...x, code: e.target.value } : x)) })} colorConfig={COLOR}><option value="">Pilih akun…</option>{accounts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}</Select></div>
              <div className="col-span-3"><TextInput type="number" placeholder="Debit" value={l.debit} onChange={(e) => setModal({ ...modal, lines: modal.lines.map((x, j) => (j === i ? { ...x, debit: e.target.value } : x)) })} colorConfig={COLOR} /></div>
              <div className="col-span-3"><TextInput type="number" placeholder="Kredit" value={l.credit} onChange={(e) => setModal({ ...modal, lines: modal.lines.map((x, j) => (j === i ? { ...x, credit: e.target.value } : x)) })} colorConfig={COLOR} /></div>
            </div>
          ))}
          <div className="flex justify-between items-center mt-2">
            <Button variant="secondary" colorConfig={COLOR} onClick={() => setModal({ ...modal, lines: [...modal.lines, { code: "", debit: "", credit: "" }] })}>+ Baris</Button>
            <div className="text-xs tabular-nums" style={{ color: COLOR.inkSoft }}>Debit {fmtIDR(modal.lines.reduce((s, l) => s + (Number(l.debit) || 0), 0))} · Kredit {fmtIDR(modal.lines.reduce((s, l) => s + (Number(l.credit) || 0), 0))}</div>
          </div>
          <Button onClick={saveManual} disabled={busy} className="w-full justify-center mt-3" colorConfig={COLOR}>Simpan</Button>
        </Modal>
      )}
    </div>
  );
}
