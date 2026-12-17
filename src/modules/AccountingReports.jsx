import React, { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import { Card, Field, Select, TextInput, Button, Badge, ResponsiveTable } from "../components/UIComponents";
import { ledgerFor, trialBalance, balanceSheet, cashFlow } from "../accounting/reports";

// Laporan akuntansi dari jurnal (tab Keuangan): Buku Besar, Neraca Saldo, Neraca, Arus Kas.
// Semuanya dihitung dari `entries` yang sama dengan tab Jurnal dan Kas & Bank.

const TH = "px-4 py-2 font-medium text-xs uppercase tracking-wide";

function Head({ companyName, title, sub, COLOR }) {
  return (
    <div className="border-b pb-3 mb-4 text-center">
      <div className="text-base font-bold uppercase tracking-wide" style={{ color: COLOR.ink }}>{companyName || "PT WIRYATAMA PUTERA MANDIRI"}</div>
      <h3 className="font-bold text-sm uppercase" style={{ color: COLOR.primary }}>{title}</h3>
      <p className="text-xs" style={{ color: COLOR.inkSoft }}>{sub}</p>
    </div>
  );
}

function PrintButton() {
  return <Button onClick={() => window.print()} variant="ghost" className="text-xs"><Printer size={14} /> Cetak</Button>;
}

// Susunan laporan keuangan: judul bagian, baris, subtotal, total
function Statement({ rows, fmtIDR }) {
  return (
    <div className="space-y-1 text-sm tabular-nums">
      {rows.map((r, i) => {
        if (r.t === "h") return <div key={i} className="pt-3 pb-1 font-bold text-emerald-900 uppercase text-xs tracking-wide">{r.label}</div>;
        if (r.t === "sub") return <div key={i} className="pt-2 pb-0.5 font-semibold text-gray-800 pl-2">{r.label}</div>;
        if (r.t === "note") return <div key={i} className="text-xs text-gray-500 pl-4 py-1">{r.label}</div>;
        if (r.t === "line") return <div key={i} className="flex justify-between py-1 border-b border-dashed text-gray-700 pl-6"><span>{r.label}</span><span className={r.amount < 0 ? "text-red-600" : ""}>{fmtIDR(r.amount)}</span></div>;
        if (r.t === "total") return <div key={i} className="flex justify-between py-1.5 border-b font-semibold text-gray-800 pl-2"><span>{r.label}</span><span>{fmtIDR(r.amount)}</span></div>;
        return <div key={i} className="flex justify-between py-2.5 border-b-2 font-extrabold bg-emerald-50 text-emerald-900 px-2 rounded"><span>{r.label}</span><span className="whitespace-nowrap">{fmtIDR(r.amount)}</span></div>;
      })}
    </div>
  );
}

// ---------------- BUKU BESAR ----------------
export function Ledger({ entries, accounts, settings, fmtIDR, fmtDate, todayISO, COLOR, companyName }) {
  const active = useMemo(() => new Set((entries || []).flatMap((e) => e.lines.map((l) => l.code))), [entries]);
  // Akun awal: kas/bank yang sudah ada transaksinya, kalau tidak ada akun lain yang bertransaksi
  const [code, setCode] = useState(() => (accounts.find((a) => a.cash && active.has(a.code)) || accounts.find((a) => active.has(a.code)) || accounts[0])?.code || "");
  const [from, setFrom] = useState(settings.startDate);
  const [to, setTo] = useState(todayISO());
  const account = accounts.find((a) => a.code === code);
  const data = useMemo(() => (account ? ledgerFor(entries, account, from, to) : null), [entries, account, from, to]);
  const normalLabel = account && (["aset", "hpp", "beban"].includes(account.type) !== !!account.contra) ? "Debit" : "Kredit";

  return (
    <div>
      <Card colorConfig={COLOR} className="mb-3 !p-3 no-print">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <div className="col-span-2">
            <Field label="Akun" colorConfig={COLOR}>
              <Select value={code} onChange={(e) => setCode(e.target.value)} colorConfig={COLOR}>
                {accounts.map((a) => <option key={a.code} value={a.code}>{a.code} · {a.name}{active.has(a.code) ? "" : " (belum ada transaksi)"}</option>)}
              </Select>
            </Field>
          </div>
          <Field label="Dari" colorConfig={COLOR}><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Sampai" colorConfig={COLOR}><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} colorConfig={COLOR} /></Field>
        </div>
        <div className="flex justify-end"><PrintButton /></div>
      </Card>

      {data && account && (
        <div className="printable-area">
          <Head companyName={companyName} COLOR={COLOR} title={`Buku Besar · ${account.code} ${account.name}`} sub={`Periode ${fmtDate(from)} s/d ${fmtDate(to)} · saldo normal ${normalLabel}`} />
          <ResponsiveTable minWidth={680} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>
              {["Tanggal", "No. Ref", "Keterangan", "Debit", "Kredit", `Saldo (${normalLabel})`].map((h, i) => <th key={h} className={`${i > 2 ? "text-right" : "text-left"} ${TH}`} style={{ color: COLOR.primary }}>{h}</th>)}
            </tr></thead>
            <tbody>
              <tr style={{ borderTop: `1px solid ${COLOR.border}` }}>
                <td className="px-4 py-1.5 text-xs" colSpan={5} style={{ color: COLOR.inkSoft }}>Saldo awal periode</td>
                <td className="px-4 py-1.5 text-right tabular-nums font-medium" style={{ color: COLOR.ink }}>{fmtIDR(data.opening)}</td>
              </tr>
              {data.rows.map((r, i) => (
                <tr key={i} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                  <td className="px-4 py-1.5 text-xs tabular-nums whitespace-nowrap" style={{ color: COLOR.inkSoft }}>{fmtDate(r.date)}</td>
                  <td className="px-4 py-1.5 text-xs" style={{ color: COLOR.ink }}>{r.ref}</td>
                  <td className="px-4 py-1.5 text-sm" style={{ color: COLOR.ink }}>{r.memo}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums" style={{ color: COLOR.ink }}>{r.debit ? fmtIDR(r.debit) : ""}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums" style={{ color: COLOR.ink }}>{r.credit ? fmtIDR(r.credit) : ""}</td>
                  <td className="px-4 py-1.5 text-right tabular-nums font-medium" style={{ color: r.balance < 0 ? COLOR.danger : COLOR.ink }}>{fmtIDR(r.balance)}</td>
                </tr>
              ))}
              {data.rows.length === 0 && <tr style={{ borderTop: `1px solid ${COLOR.border}` }}><td colSpan={6} className="px-4 py-4 text-center text-xs" style={{ color: COLOR.inkSoft }}>Tidak ada transaksi di periode ini.</td></tr>}
              <tr style={{ borderTop: `2px solid ${COLOR.border}` }}>
                <td colSpan={3} className="px-4 py-2 text-sm font-semibold text-right" style={{ color: COLOR.ink }}>Total mutasi · saldo akhir</td>
                <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(data.debit)}</td>
                <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(data.credit)}</td>
                <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(data.closing)}</td>
              </tr>
            </tbody>
          </ResponsiveTable>
        </div>
      )}
    </div>
  );
}

// ---------------- NERACA SALDO ----------------
export function TrialBalance({ entries, accounts, fmtIDR, fmtDate, todayISO, COLOR, companyName }) {
  const [asOf, setAsOf] = useState(todayISO());
  const [showZero, setShowZero] = useState(false);
  const tb = useMemo(() => trialBalance(entries, accounts, asOf), [entries, accounts, asOf]);
  const rows = tb.rows.filter((r) => showZero || r.debit || r.credit);
  const ok = Math.abs(tb.diff) < 1;

  return (
    <div>
      <Card colorConfig={COLOR} className="mb-3 !p-3 no-print">
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 items-end">
          <Field label="Per tanggal" colorConfig={COLOR}><TextInput type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} colorConfig={COLOR} /></Field>
          <label className="flex items-center gap-2 text-sm pb-3 cursor-pointer" style={{ color: COLOR.ink }}>
            <input type="checkbox" checked={showZero} onChange={(e) => setShowZero(e.target.checked)} /> Tampilkan akun saldo nol
          </label>
          <div className="pb-2 sm:col-start-4 text-right"><PrintButton /></div>
        </div>
      </Card>
      <div className="printable-area">
        <Head companyName={companyName} COLOR={COLOR} title="Neraca Saldo" sub={`Per ${fmtDate(asOf)} · saldo kumulatif sejak mulai pembukuan`} />
        <ResponsiveTable minWidth={520} colorConfig={COLOR}>
          <thead><tr style={{ background: COLOR.primarySoft }}>
            {["Kode", "Nama akun", "Debit", "Kredit"].map((h, i) => <th key={h} className={`${i > 1 ? "text-right" : "text-left"} ${TH}`} style={{ color: COLOR.primary }}>{h}</th>)}
          </tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.code} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                <td className="px-4 py-1.5 text-xs tabular-nums" style={{ color: COLOR.inkSoft }}>{r.code}</td>
                <td className="px-4 py-1.5 text-sm" style={{ color: COLOR.ink }}>{r.name}</td>
                <td className="px-4 py-1.5 text-right tabular-nums" style={{ color: COLOR.ink }}>{r.debit ? fmtIDR(r.debit) : ""}</td>
                <td className="px-4 py-1.5 text-right tabular-nums" style={{ color: COLOR.ink }}>{r.credit ? fmtIDR(r.credit) : ""}</td>
              </tr>
            ))}
            <tr style={{ borderTop: `2px solid ${COLOR.border}` }}>
              <td colSpan={2} className="px-4 py-2 text-sm font-semibold text-right" style={{ color: COLOR.ink }}>Total</td>
              <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(tb.debit)}</td>
              <td className="px-4 py-2 text-right tabular-nums font-semibold" style={{ color: COLOR.ink }}>{fmtIDR(tb.credit)}</td>
            </tr>
          </tbody>
        </ResponsiveTable>
        <div className="mt-3 text-xs">
          {ok ? <Badge tone="good" colorConfig={COLOR}>Seimbang</Badge> : <Badge tone="danger" colorConfig={COLOR}>Tidak seimbang · selisih {fmtIDR(Math.abs(tb.diff))}</Badge>}
        </div>
      </div>
    </div>
  );
}

// ---------------- NERACA ----------------
export function BalanceSheet({ entries, accounts, fmtIDR, fmtDate, todayISO, COLOR, companyName }) {
  const [asOf, setAsOf] = useState(todayISO());
  const b = useMemo(() => balanceSheet(entries, accounts, asOf), [entries, accounts, asOf]);
  const group = (title, lines, total, totalLabel) => lines.length ? [
    { t: "sub", label: title }, ...lines.map((l) => ({ t: "line", label: l.code ? `${l.name}` : l.name, amount: l.amount })), { t: "total", label: totalLabel, amount: total },
  ] : [];
  const rows = [
    { t: "h", label: "Aset" },
    ...group("Aset Lancar", b.asetLancar, b.totalAsetLancar, "Total Aset Lancar"),
    ...group("Aset Tetap", b.asetTetap, b.totalAsetTetap, "Total Aset Tetap"),
    { t: "grand", label: "TOTAL ASET", amount: b.totalAset },
    { t: "h", label: "Liabilitas" },
    ...group("Liabilitas Jangka Pendek", b.liabPendek, b.totalLiabPendek, "Total Liabilitas Jangka Pendek"),
    ...group("Liabilitas Jangka Panjang", b.liabPanjang, b.totalLiabPanjang, "Total Liabilitas Jangka Panjang"),
    { t: "total", label: "Total Liabilitas", amount: b.totalLiab },
    { t: "h", label: "Ekuitas" },
    ...b.ekuitas.map((l) => ({ t: "line", label: l.name, amount: l.amount })),
    { t: "total", label: "Total Ekuitas", amount: b.totalEkuitas },
    { t: "grand", label: "TOTAL LIABILITAS + EKUITAS", amount: b.totalLiabEkuitas },
  ];
  const ok = Math.abs(b.diff) < 1;

  return (
    <div className="space-y-4 max-w-3xl">
      <Card colorConfig={COLOR} className="!p-3 no-print">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Per tanggal" colorConfig={COLOR}><TextInput type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} colorConfig={COLOR} /></Field>
          <div className="pb-3 ml-auto"><PrintButton /></div>
        </div>
      </Card>
      <Card className="!p-6 bg-white printable-area">
        <Head companyName={companyName} COLOR={COLOR} title="Neraca" sub={`Per ${fmtDate(asOf)}`} />
        <Statement rows={rows} fmtIDR={fmtIDR} />
        <div className="mt-3 text-xs">
          {ok ? <Badge tone="good" colorConfig={COLOR}>Seimbang: aset = liabilitas + ekuitas</Badge> : <Badge tone="danger" colorConfig={COLOR}>Belum seimbang · selisih {fmtIDR(Math.abs(b.diff))}. Cek tab Jurnal untuk jurnal yang tidak seimbang atau Saldo Awal.</Badge>}
        </div>
        <p className="text-[11px] mt-2 text-gray-500">Laba (rugi) berjalan = pendapatan dikurangi HPP dan beban sejak mulai pembukuan, belum ditutup ke Saldo Laba Ditahan.</p>
      </Card>
    </div>
  );
}

// ---------------- ARUS KAS ----------------
export function CashFlow({ entries, accounts, settings, fmtIDR, fmtDate, todayISO, COLOR, companyName }) {
  const [from, setFrom] = useState(settings.startDate);
  const [to, setTo] = useState(todayISO());
  const c = useMemo(() => cashFlow(entries, accounts, from, to), [entries, accounts, from, to]);
  const section = (title, s, totalLabel) => [
    { t: "h", label: title },
    ...(s.lines.length ? s.lines.map((l) => ({ t: "line", label: l.label, amount: l.amount })) : [{ t: "note", label: "Tidak ada transaksi" }]),
    { t: "total", label: totalLabel, amount: s.total },
  ];
  const rows = [
    ...section("Arus kas dari aktivitas operasi", c.operasi, "Kas bersih dari aktivitas operasi"),
    ...section("Arus kas dari aktivitas investasi", c.investasi, "Kas bersih dari aktivitas investasi"),
    ...section("Arus kas dari aktivitas pendanaan", c.pendanaan, "Kas bersih dari aktivitas pendanaan"),
    { t: "grand", label: "Kenaikan (penurunan) kas bersih", amount: c.net },
    { t: "total", label: "Saldo kas & bank awal periode", amount: c.opening },
    { t: "grand", label: "Saldo kas & bank akhir periode", amount: c.closing },
  ];

  return (
    <div className="space-y-4 max-w-3xl">
      <Card colorConfig={COLOR} className="!p-3 no-print">
        <div className="flex flex-wrap items-end gap-3">
          <Field label="Dari" colorConfig={COLOR}><TextInput type="date" value={from} onChange={(e) => setFrom(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label="Sampai" colorConfig={COLOR}><TextInput type="date" value={to} onChange={(e) => setTo(e.target.value)} colorConfig={COLOR} /></Field>
          <div className="pb-3 ml-auto"><PrintButton /></div>
        </div>
      </Card>
      <Card className="!p-6 bg-white printable-area">
        <Head companyName={companyName} COLOR={COLOR} title="Laporan Arus Kas" sub={`Periode ${fmtDate(from)} s/d ${fmtDate(to)}`} />
        <Statement rows={rows} fmtIDR={fmtIDR} />
        <p className="text-[11px] mt-3 text-gray-500">Metode langsung, dihitung dari mutasi akun Kas & Bank di Jurnal. Pemindahan antar kas/bank tidak dihitung. Jurnal manual dikelompokkan menurut akun lawannya: akun modal dan prive = pendanaan, pinjaman = pendanaan, aset tetap = investasi, selain itu = operasi.</p>
      </Card>
    </div>
  );
}
