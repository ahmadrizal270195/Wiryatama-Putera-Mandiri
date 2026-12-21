import React, { useEffect, useMemo, useState } from "react";
import { Card, Button, Field, TextInput, Select, ResponsiveTable, Badge } from "../components/UIComponents";

// =====================================================================
//  REKONSILIASI KAS & BANK
//  Mencocokkan saldo pembukuan dengan rekening koran / uang fisik.
//  Pengguna mencentang transaksi yang SUDAH muncul di mutasi bank; sisanya dianggap
//  belum tercatat di bank (transit). Saldo bank seharusnya = saldo pembukuan - transaksi transit.
//  Tersimpan di pengaturan akuntansi: settings.recon[idAkun] = { cleared:[kunci], stmtDate, stmtBalance }
// =====================================================================
const keyOf = (e, i) => `${e.id}#${i}`;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

export default function CashRecon({ cashAccounts, entries, settings, persist, busy, notify, fmtIDR, fmtDate, todayISO, COLOR }) {
  const [accId, setAccId] = useState(cashAccounts.find((c) => c.kind === "bank")?.id || cashAccounts[0]?.id || "");
  const acct = cashAccounts.find((c) => c.id === accId);
  const saved = settings.recon?.[accId] || {};
  const [asOf, setAsOf] = useState(todayISO());
  const [stmt, setStmt] = useState("");
  const [cleared, setCleared] = useState(() => new Set(saved.cleared || []));
  const [onlyOpen, setOnlyOpen] = useState(false);

  useEffect(() => {
    const s = settings.recon?.[accId] || {};
    setCleared(new Set(s.cleared || []));
    setStmt(s.stmtBalance !== undefined && s.stmtBalance !== null ? String(s.stmtBalance) : "");
    setAsOf(s.stmtDate || todayISO());
  }, [accId]); // eslint-disable-line

  const rows = useMemo(() => {
    if (!acct) return [];
    const out = [];
    [...entries].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).forEach((e) => {
      if (e.date > asOf) return;
      e.lines.forEach((l, i) => {
        if (l.code !== acct.code) return;
        out.push({ key: keyOf(e, i), date: e.date, ref: e.ref, memo: e.memo, debit: l.debit, credit: l.credit, opening: !!e.openingEntry });
      });
    });
    return out;
  }, [entries, acct, asOf]);

  const isCleared = (r) => r.opening || cleared.has(r.key);
  const book = rows.reduce((s, r) => s + r.debit - r.credit, 0);
  const transit = rows.filter((r) => !isCleared(r));
  const transitIn = transit.reduce((s, r) => s + r.debit, 0);
  const transitOut = transit.reduce((s, r) => s + r.credit, 0);
  const expectedBank = book - (transitIn - transitOut);
  const stmtNum = stmt === "" ? null : num(stmt);
  const diff = stmtNum === null ? null : stmtNum - expectedBank;
  const match = diff !== null && Math.abs(diff) < 1;

  const toggle = (key) => setCleared((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const shown = onlyOpen ? rows.filter((r) => !isCleared(r)) : rows;

  async function save() {
    const allKeys = new Set(rows.map((r) => r.key));
    // simpan centang untuk periode ini + centang lama di luar tampilan (tanggal setelah "per tanggal")
    const keep = [...(saved.cleared || [])].filter((k) => !allKeys.has(k));
    const next = { ...(settings.recon || {}), [accId]: { cleared: [...keep, ...[...cleared].filter((k) => allKeys.has(k))], stmtDate: asOf, stmtBalance: stmtNum } };
    await persist({ ...settings, recon: next }, "Rekonsiliasi tersimpan");
  }

  if (!acct) return <div className="text-sm" style={{ color: COLOR.inkSoft }}>Belum ada akun kas / bank.</div>;
  const th = "text-left px-4 py-2 font-medium text-xs uppercase tracking-wide";

  return (
    <div>
      <Card colorConfig={COLOR} className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Akun kas / bank" colorConfig={COLOR}>
            <Select value={accId} onChange={(e) => setAccId(e.target.value)} colorConfig={COLOR}>
              {cashAccounts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </Select>
          </Field>
          <Field label="Per tanggal" colorConfig={COLOR}><TextInput type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label={acct.kind === "kas" ? "Saldo kas fisik (Rp)" : "Saldo rekening koran (Rp)"} colorConfig={COLOR}>
            <TextInput type="number" value={stmt} onChange={(e) => setStmt(e.target.value)} placeholder="Isi dari rekening koran" colorConfig={COLOR} />
          </Field>
        </div>
      </Card>

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-4">
        {[
          ["Saldo menurut pembukuan", fmtIDR(book), null],
          ["Belum muncul di bank (masuk)", fmtIDR(transitIn), null],
          ["Belum muncul di bank (keluar)", fmtIDR(transitOut), null],
          ["Saldo bank seharusnya", fmtIDR(expectedBank), null],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl border p-3" style={{ background: COLOR.cardSoft, borderColor: COLOR.border }}>
            <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{l}</div>
            <div className="text-lg font-extrabold tabular-nums whitespace-nowrap" style={{ color: COLOR.ink }}>{v}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border p-3 mb-4 flex flex-wrap items-center justify-between gap-2" style={{ borderColor: COLOR.border, background: diff === null ? COLOR.cardSoft : match ? COLOR.goodSoft : COLOR.dangerSoft }}>
        <div>
          <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>Selisih (rekening koran dikurangi saldo bank seharusnya)</div>
          <div className="text-xl font-extrabold tabular-nums" style={{ color: diff === null ? COLOR.inkSoft : match ? COLOR.good : COLOR.danger }}>{diff === null ? "Isi saldo rekening koran" : fmtIDR(diff)}</div>
        </div>
        {diff !== null && <Badge tone={match ? "good" : "danger"} colorConfig={COLOR}>{match ? "Cocok" : "Belum cocok"}</Badge>}
      </div>

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <Button variant="secondary" colorConfig={COLOR} onClick={() => setCleared(new Set([...cleared, ...rows.map((r) => r.key)]))}>Centang semua</Button>
        <Button variant="secondary" colorConfig={COLOR} onClick={() => setCleared(new Set([...cleared].filter((k) => !rows.some((r) => r.key === k))))}>Hapus semua centang</Button>
        <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={{ color: COLOR.ink }}><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Hanya yang belum dicentang</label>
        <div className="flex-1" />
        <Button onClick={save} disabled={busy} colorConfig={COLOR}>Simpan rekonsiliasi</Button>
      </div>

      <ResponsiveTable minWidth={560} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>
          <th className={th} style={{ color: COLOR.primary, width: 56 }}>Di bank</th>
          {["Tanggal", "Keterangan", "Masuk", "Keluar"].map((h, i) => <th key={h} className={th + (i > 1 ? " text-right" : "")} style={{ color: COLOR.primary }}>{h}</th>)}
        </tr></thead>
        <tbody>
          {shown.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada transaksi pada akun ini sampai tanggal tersebut.</td></tr>}
          {shown.map((r) => (
            <tr key={r.key} style={{ borderTop: `1px solid ${COLOR.border}`, opacity: isCleared(r) ? 0.75 : 1 }}>
              <td className="px-4 py-2"><input type="checkbox" checked={isCleared(r)} disabled={r.opening} onChange={() => toggle(r.key)} aria-label="Sudah muncul di mutasi bank" style={{ width: 18, height: 18 }} /></td>
              <td className="px-4 py-2 text-xs tabular-nums whitespace-nowrap" style={{ color: COLOR.inkSoft }}>{fmtDate(r.date)}</td>
              <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{r.memo || r.ref}{r.ref && r.memo ? <span className="block text-[11px]" style={{ color: COLOR.inkSoft }}>{r.ref}</span> : null}</td>
              <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{r.debit > 0 ? fmtIDR(r.debit) : ""}</td>
              <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{r.credit > 0 ? fmtIDR(r.credit) : ""}</td>
            </tr>
          ))}
        </tbody>
      </ResponsiveTable>
      <p className="text-[11px] mt-3" style={{ color: COLOR.inkSoft }}>Cara pakai: pilih akun dan tanggal rekening koran, isi saldo akhir di rekening koran, lalu centang setiap transaksi yang sudah muncul di mutasi bank. Yang belum dicentang dianggap masih transit (misalnya transfer yang belum masuk). Selisih Rp0 berarti cocok. Kalau masih selisih, biasanya ada transaksi yang belum dicatat (biaya admin bank, bunga, setoran) atau salah nominal; catat lewat Jurnal Manual atau perbaiki transaksinya. Saldo Awal otomatis dianggap sudah cocok.</p>
    </div>
  );
}
