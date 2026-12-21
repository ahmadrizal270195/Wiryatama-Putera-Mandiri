import React, { useEffect, useMemo, useState } from "react";
import { Card, Button, Field, TextInput, Select, ResponsiveTable, Badge } from "../components/UIComponents";
import { parseBankText, withLineIds, matchBank } from "../accounting/bankImport";

// =====================================================================
//  REKONSILIASI KAS & BANK (berdasarkan mutasi bank)
//  1) Impor mutasi bank (CSV / tempel dari Excel) -> tersimpan per akun per bulan di data akuntansi.
//  2) Mutasi dicocokkan otomatis dengan transaksi di pembukuan (jumlah dan arah sama, tanggal terdekat +-7 hari).
//  3) Sisanya: "ada di bank, belum di pembukuan" (bisa dicatat jurnal / dipasangkan manual) dan
//     "ada di pembukuan, belum muncul di bank" (transit; bisa dicentang manual).
//  Selisih = (saldo bank + transit masuk - transit keluar) - (saldo pembukuan + mutasi bank belum dibukukan).
//  Pengaturan tersimpan di settings.recon[idAkun] = { cleared:[kunci], pairs:{idBank:kunci}, stmtDate, stmtBalance }
// =====================================================================
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const keyOf = (e, i) => `${e.id}#${i}`;
const COUNTER_IN = "4-9000", COUNTER_OUT = "6-1900";

export default function CashRecon({ cashAccounts, accounts, entries, settings, persist, busy, notify, uid, statements, saveStatements, fmtIDR, fmtDate, todayISO, COLOR }) {
  const [accId, setAccId] = useState(cashAccounts.find((c) => c.kind === "bank")?.id || cashAccounts[0]?.id || "");
  const acct = cashAccounts.find((c) => c.id === accId);
  const [asOf, setAsOf] = useState(todayISO());
  const [stmt, setStmt] = useState("");
  const [cleared, setCleared] = useState(new Set());
  const [pairs, setPairs] = useState({});
  const [onlyOpen, setOnlyOpen] = useState(true);
  const [text, setText] = useState("");
  const [preview, setPreview] = useState(null);
  const [counter, setCounter] = useState({}); // idBaris bank -> kode akun lawan

  useEffect(() => {
    const s = settings.recon?.[accId] || {};
    setCleared(new Set(s.cleared || []));
    setPairs(s.pairs || {});
    setStmt(s.stmtBalance !== undefined && s.stmtBalance !== null ? String(s.stmtBalance) : "");
    setAsOf(s.stmtDate || todayISO());
    setPreview(null); setText("");
  }, [accId]); // eslint-disable-line

  const start = settings.startDate || "";
  const myStatements = useMemo(() => (statements || []).filter((s) => s.accountId === accId), [statements, accId]);
  const allBank = useMemo(() => myStatements.flatMap((s) => s.lines || []).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)), [myStatements]);
  const bankLines = useMemo(() => allBank.filter((l) => l.date >= start && l.date <= asOf), [allBank, start, asOf]);
  const hasBank = bankLines.length > 0;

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

  const { matched, usedBook } = useMemo(() => matchBank(bankLines, rows, pairs), [bankLines, rows, pairs]);
  const status = (r) => (r.opening ? "opening" : usedBook.has(r.key) ? "match" : cleared.has(r.key) ? "tick" : "transit");
  const book = rows.reduce((s, r) => s + r.debit - r.credit, 0);
  const transit = rows.filter((r) => status(r) === "transit");
  const transitIn = transit.reduce((s, r) => s + r.debit, 0);
  const transitOut = transit.reduce((s, r) => s + r.credit, 0);
  const bankOnly = bankLines.filter((b) => !matched[b.id]);
  const bankOnlyIn = bankOnly.reduce((s, b) => s + b.in, 0);
  const bankOnlyOut = bankOnly.reduce((s, b) => s + b.out, 0);
  const autoBal = useMemo(() => { for (let i = bankLines.length - 1; i >= 0; i--) if (bankLines[i].bal !== null && bankLines[i].bal !== undefined) return bankLines[i].bal; return null; }, [bankLines]);
  const stmtNum = stmt !== "" ? num(stmt) : autoBal;
  const adjBank = stmtNum === null ? null : stmtNum + transitIn - transitOut;
  const adjBook = book + bankOnlyIn - bankOnlyOut;
  const diff = adjBank === null ? null : adjBank - adjBook;
  const match = diff !== null && Math.abs(diff) < 1;

  const toggle = (key) => setCleared((s) => { const n = new Set(s); n.has(key) ? n.delete(key) : n.add(key); return n; });
  const shownRows = onlyOpen ? rows.filter((r) => status(r) === "transit") : rows;

  async function save() {
    const allKeys = new Set(rows.map((r) => r.key));
    const old = settings.recon?.[accId]?.cleared || [];
    const keep = old.filter((k) => !allKeys.has(k));
    const next = { ...(settings.recon || {}), [accId]: { cleared: [...keep, ...[...cleared].filter((k) => allKeys.has(k))], pairs, stmtDate: asOf, stmtBalance: stmt !== "" ? num(stmt) : null } };
    await persist({ ...settings, recon: next }, "Rekonsiliasi tersimpan");
  }

  // ---- Impor ----
  function readFile(file) {
    if (!file) return;
    const fr = new FileReader();
    fr.onload = () => { setText(String(fr.result || "")); setPreview(null); };
    fr.onerror = () => notify("File tidak bisa dibaca", "danger");
    fr.readAsText(file);
  }
  function parse() {
    const r = parseBankText(text);
    if (r.error) { setPreview({ ...r, lines: [] }); return; }
    let lines = r.lines;
    if (lines.length > 1 && lines[0].date > lines[lines.length - 1].date) lines = [...lines].reverse(); // file terbaru di atas -> urut naik
    setPreview({ ...r, lines: withLineIds(lines) });
  }
  async function saveImport() {
    if (!preview?.lines?.length) return;
    const byMonth = {};
    preview.lines.forEach((l) => { const m = l.date.slice(0, 7); (byMonth[m] = byMonth[m] || []).push(l); });
    let next = [...(statements || [])];
    Object.entries(byMonth).forEach(([m, lines]) => {
      const id = `bs:${accId}:${m}`;
      const cur = next.find((s) => s.id === id);
      const map = new Map((cur?.lines || []).map((l) => [l.id, l]));
      lines.forEach((l) => map.set(l.id, l));
      const merged = [...map.values()].sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
      const item = { id, accountId: accId, month: m, lines: merged };
      next = cur ? next.map((s) => (s.id === id ? item : s)) : [...next, item];
    });
    if (await saveStatements(next, `${preview.lines.length} mutasi bank diimpor`)) { setPreview(null); setText(""); }
  }
  async function clearStatements() {
    if (!confirm(`Hapus semua mutasi bank yang diimpor untuk "${acct.name}"? Transaksi di pembukuan tidak ikut terhapus.`)) return;
    await saveStatements((statements || []).filter((s) => s.accountId !== accId), "Mutasi bank dihapus");
  }

  // ---- Mutasi bank yang belum ada di pembukuan ----
  async function recordJournal(b) {
    const isIn = b.in > 0, amt = isIn ? b.in : b.out;
    const code = counter[b.id] || (isIn ? COUNTER_IN : COUNTER_OUT);
    const lines = isIn ? [{ code: acct.code, debit: amt, credit: 0 }, { code, debit: 0, credit: amt }] : [{ code, debit: amt, credit: 0 }, { code: acct.code, debit: 0, credit: amt }];
    const item = { id: uid(), date: b.date, ref: "Mutasi bank", memo: (b.desc || "Mutasi bank").slice(0, 120), lines };
    await persist({ ...settings, manual: [...(settings.manual || []), item] }, "Jurnal manual dicatat dari mutasi bank");
  }
  const openBookFor = (b) => rows.filter((r) => !r.opening && !usedBook.has(r.key) && (b.in > 0 ? r.debit > 0 : r.credit > 0));
  const label = (r) => `${fmtDate(r.date)} · ${fmtIDR(r.debit > 0 ? r.debit : r.credit)} · ${(r.memo || r.ref || "").slice(0, 28)}`;
  const counterOpts = accounts.filter((a) => !a.cash);

  if (!acct) return <div className="text-sm" style={{ color: COLOR.inkSoft }}>Belum ada akun kas / bank.</div>;
  const th = "text-left px-4 py-2 font-medium text-xs uppercase tracking-wide";
  const isBank = acct.kind === "bank";
  const range = allBank.length ? `${fmtDate(allBank[0].date)} sampai ${fmtDate(allBank[allBank.length - 1].date)}` : "";

  return (
    <div>
      <Card colorConfig={COLOR} className="mb-4">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Akun kas / bank" colorConfig={COLOR}>
            <Select value={accId} onChange={(e) => setAccId(e.target.value)} colorConfig={COLOR}>{cashAccounts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          </Field>
          <Field label="Per tanggal" colorConfig={COLOR}><TextInput type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} colorConfig={COLOR} /></Field>
          <Field label={isBank ? "Saldo rekening koran (Rp)" : "Saldo kas fisik (Rp)"} colorConfig={COLOR}>
            <TextInput type="number" value={stmt} onChange={(e) => setStmt(e.target.value)} placeholder={autoBal !== null ? `Otomatis dari mutasi: ${Math.round(autoBal)}` : "Isi dari rekening koran"} colorConfig={COLOR} />
          </Field>
        </div>
      </Card>

      {isBank && (
        <Card colorConfig={COLOR} className="mb-4">
          <div className="text-sm font-semibold mb-1" style={{ color: COLOR.ink }}>Impor mutasi bank</div>
          <p className="text-[11px] mb-3" style={{ color: COLOR.inkSoft }}>
            {allBank.length ? <>Tersimpan {allBank.length} mutasi ({range}). </> : "Belum ada mutasi yang diimpor. "}
            Unduh mutasi dari internet banking dalam format CSV (atau di Excel pilih Simpan sebagai CSV), lalu pilih file di bawah. Bisa juga menyalin baris dari Excel dan menempelnya. Wajib ada baris judul kolom (Tanggal, Keterangan, Debet/Kredit atau Jumlah). Impor ulang periode yang tumpang tindih tidak menggandakan data.
          </p>
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <input type="file" accept=".csv,.txt,.tsv,text/csv,text/plain" onChange={(e) => { readFile(e.target.files?.[0]); e.target.value = ""; }} className="text-xs" style={{ color: COLOR.ink }} />
            {allBank.length > 0 && <Button variant="secondary" colorConfig={COLOR} onClick={clearStatements} disabled={busy}>Hapus mutasi akun ini</Button>}
          </div>
          <textarea value={text} onChange={(e) => { setText(e.target.value); setPreview(null); }} rows={4} placeholder="atau tempel isi mutasi di sini (termasuk baris judul kolom)"
            className="w-full rounded-lg border p-2 text-xs font-mono mb-2" style={{ borderColor: COLOR.border, background: COLOR.cardSoft, color: COLOR.ink }} />
          <Button variant="secondary" colorConfig={COLOR} onClick={parse} disabled={!text.trim()}>Baca mutasi</Button>
          {preview && (
            <div className="mt-3 text-xs" style={{ color: COLOR.ink }}>
              {preview.warnings.map((w, i) => <div key={i} style={{ color: preview.error ? COLOR.danger : COLOR.warn }}>{w}</div>)}
              {!preview.error && (
                <>
                  <div className="mt-1">
                    Terbaca <b>{preview.lines.length}</b> transaksi, {fmtDate(preview.lines[0].date)} sampai {fmtDate(preview.lines[preview.lines.length - 1].date)}. Masuk {fmtIDR(preview.lines.reduce((s, l) => s + l.in, 0))}, keluar {fmtIDR(preview.lines.reduce((s, l) => s + l.out, 0))}.
                    {preview.lines.some((l) => l.date < start) && <span style={{ color: COLOR.warn }}> Transaksi sebelum {fmtDate(start)} disimpan tetapi tidak ikut dicocokkan.</span>}
                  </div>
                  <ResponsiveTable minWidth={420} colorConfig={COLOR}>
                    <thead><tr style={{ background: COLOR.primarySoft }}>{["Tanggal", "Keterangan", "Masuk", "Keluar"].map((h, i) => <th key={h} className={th + (i > 1 ? " text-right" : "")} style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
                    <tbody>{preview.lines.slice(0, 5).map((l) => (
                      <tr key={l.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                        <td className="px-4 py-1.5 tabular-nums whitespace-nowrap">{fmtDate(l.date)}</td><td className="px-4 py-1.5">{l.desc}</td>
                        <td className="px-4 py-1.5 text-right tabular-nums">{l.in > 0 ? fmtIDR(l.in) : ""}</td><td className="px-4 py-1.5 text-right tabular-nums">{l.out > 0 ? fmtIDR(l.out) : ""}</td>
                      </tr>))}</tbody>
                  </ResponsiveTable>
                  {preview.lines.length > 5 && <div className="mt-1" style={{ color: COLOR.inkSoft }}>dan {preview.lines.length - 5} transaksi lainnya</div>}
                  <div className="mt-2"><Button onClick={saveImport} disabled={busy} colorConfig={COLOR}>Simpan {preview.lines.length} mutasi ke {acct.name}</Button></div>
                </>
              )}
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4 mb-4">
        {[
          ["Saldo menurut pembukuan", fmtIDR(book)],
          ["Saldo rekening koran", stmtNum === null ? "-" : fmtIDR(stmtNum)],
          ["Transit (di buku, belum di bank)", fmtIDR(transitIn - transitOut)],
          ["Belum dibukukan (di bank)", fmtIDR(bankOnlyIn - bankOnlyOut)],
        ].map(([l, v]) => (
          <div key={l} className="rounded-xl border p-3" style={{ background: COLOR.cardSoft, borderColor: COLOR.border }}>
            <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{l}</div>
            <div className="text-lg font-extrabold tabular-nums whitespace-nowrap" style={{ color: COLOR.ink }}>{v}</div>
          </div>
        ))}
      </div>

      <div className="rounded-xl border p-3 mb-4 flex flex-wrap items-center justify-between gap-2" style={{ borderColor: COLOR.border, background: diff === null ? COLOR.cardSoft : match ? COLOR.goodSoft : COLOR.dangerSoft }}>
        <div>
          <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>Selisih (saldo bank setelah transit dikurangi saldo pembukuan setelah mutasi yang belum dibukukan)</div>
          <div className="text-xl font-extrabold tabular-nums" style={{ color: diff === null ? COLOR.inkSoft : match ? COLOR.good : COLOR.danger }}>{diff === null ? "Isi saldo rekening koran" : fmtIDR(diff)}</div>
          {hasBank && <div className="text-[11px]" style={{ color: COLOR.inkSoft }}>{Object.keys(matched).length} dari {bankLines.length} mutasi bank sudah cocok otomatis</div>}
        </div>
        {diff !== null && <Badge tone={match ? "good" : "danger"} colorConfig={COLOR}>{match ? "Cocok" : "Belum cocok"}</Badge>}
      </div>

      {hasBank && bankOnly.length > 0 && (
        <div className="mb-5">
          <div className="text-sm font-semibold mb-2" style={{ color: COLOR.ink }}>Ada di mutasi bank, belum di pembukuan ({bankOnly.length})</div>
          <ResponsiveTable minWidth={640} colorConfig={COLOR}>
            <thead><tr style={{ background: COLOR.primarySoft }}>{["Tanggal", "Keterangan", "Masuk", "Keluar", "Tindakan"].map((h, i) => <th key={h} className={th + (i === 2 || i === 3 ? " text-right" : "")} style={{ color: COLOR.primary }}>{h}</th>)}</tr></thead>
            <tbody>
              {bankOnly.map((b) => {
                const opts = openBookFor(b);
                return (
                  <tr key={b.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                    <td className="px-4 py-2 text-xs tabular-nums whitespace-nowrap" style={{ color: COLOR.inkSoft }}>{fmtDate(b.date)}</td>
                    <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{b.desc || "-"}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{b.in > 0 ? fmtIDR(b.in) : ""}</td>
                    <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{b.out > 0 ? fmtIDR(b.out) : ""}</td>
                    <td className="px-4 py-2">
                      <div className="flex flex-col gap-1.5 min-w-[220px]">
                        {opts.length > 0 && (
                          <Select value="" onChange={(e) => { if (e.target.value) setPairs({ ...pairs, [b.id]: e.target.value }); }} colorConfig={COLOR}>
                            <option value="">Cocokkan dengan transaksi buku…</option>
                            {opts.slice(0, 80).map((r) => <option key={r.key} value={r.key}>{label(r)}</option>)}
                          </Select>
                        )}
                        <div className="flex gap-1.5">
                          <Select value={counter[b.id] || (b.in > 0 ? COUNTER_IN : COUNTER_OUT)} onChange={(e) => setCounter({ ...counter, [b.id]: e.target.value })} colorConfig={COLOR}>
                            {counterOpts.map((a) => <option key={a.code} value={a.code}>{a.code} {a.name}</option>)}
                          </Select>
                          <Button variant="secondary" colorConfig={COLOR} onClick={() => recordJournal(b)} disabled={busy}>Catat</Button>
                        </div>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </ResponsiveTable>
          <p className="text-[11px] mt-1" style={{ color: COLOR.inkSoft }}>"Catat" membuat jurnal manual antara akun ini dan akun lawan yang dipilih (bawaan: biaya admin bank untuk uang keluar, pendapatan lain-lain untuk uang masuk). Kalau transaksinya sebenarnya sudah ada di pembukuan dengan jumlah atau tanggal berbeda, pilih "Cocokkan dengan transaksi buku".</p>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-2">
        <div className="text-sm font-semibold mr-2" style={{ color: COLOR.ink }}>{hasBank ? "Ada di pembukuan, belum muncul di bank" : "Transaksi di pembukuan"}</div>
        <Button variant="secondary" colorConfig={COLOR} onClick={() => setCleared(new Set([...cleared, ...rows.map((r) => r.key)]))}>Centang semua</Button>
        <Button variant="secondary" colorConfig={COLOR} onClick={() => { setCleared(new Set([...cleared].filter((k) => !rows.some((r) => r.key === k)))); setPairs({}); }}>Hapus centang dan pasangan</Button>
        <label className="text-xs flex items-center gap-1.5 cursor-pointer" style={{ color: COLOR.ink }}><input type="checkbox" checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} /> Hanya yang belum cocok</label>
        <div className="flex-1" />
        <Button onClick={save} disabled={busy} colorConfig={COLOR}>Simpan rekonsiliasi</Button>
      </div>
      <ResponsiveTable minWidth={560} colorConfig={COLOR}>
        <thead><tr style={{ background: COLOR.primarySoft }}>
          <th className={th} style={{ color: COLOR.primary, width: 72 }}>Di bank</th>
          {["Tanggal", "Keterangan", "Masuk", "Keluar"].map((h, i) => <th key={h} className={th + (i > 1 ? " text-right" : "")} style={{ color: COLOR.primary }}>{h}</th>)}
        </tr></thead>
        <tbody>
          {shownRows.length === 0 && <tr><td colSpan={5} className="px-4 py-6 text-center text-sm" style={{ color: COLOR.inkSoft }}>{onlyOpen && rows.length ? "Semua transaksi sudah cocok." : "Tidak ada transaksi pada akun ini sampai tanggal tersebut."}</td></tr>}
          {shownRows.map((r) => {
            const st = status(r);
            return (
              <tr key={r.key} style={{ borderTop: `1px solid ${COLOR.border}`, opacity: st === "transit" ? 1 : 0.75 }}>
                <td className="px-4 py-2">
                  {st === "match" ? <Badge tone="good" colorConfig={COLOR}>Cocok</Badge>
                    : <input type="checkbox" checked={st !== "transit"} disabled={st === "opening"} onChange={() => toggle(r.key)} aria-label="Sudah muncul di mutasi bank" style={{ width: 18, height: 18 }} />}
                </td>
                <td className="px-4 py-2 text-xs tabular-nums whitespace-nowrap" style={{ color: COLOR.inkSoft }}>{fmtDate(r.date)}</td>
                <td className="px-4 py-2 text-sm" style={{ color: COLOR.ink }}>{r.memo || r.ref}{r.ref && r.memo ? <span className="block text-[11px]" style={{ color: COLOR.inkSoft }}>{r.ref}</span> : null}</td>
                <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{r.debit > 0 ? fmtIDR(r.debit) : ""}</td>
                <td className="px-4 py-2 text-right tabular-nums text-sm" style={{ color: COLOR.ink }}>{r.credit > 0 ? fmtIDR(r.credit) : ""}</td>
              </tr>
            );
          })}
        </tbody>
      </ResponsiveTable>
      <p className="text-[11px] mt-3" style={{ color: COLOR.inkSoft }}>Cara pakai: impor mutasi bank, lalu lihat dua daftar di atas. Selisih Rp0 berarti saldo pembukuan dan rekening koran cocok. Centang manual hanya perlu untuk transaksi yang sudah ada di bank tetapi tidak ikut diimpor. Saldo Awal otomatis dianggap sudah cocok. Klik "Simpan rekonsiliasi" untuk menyimpan centang, pasangan manual, dan saldo rekening koran.</p>
    </div>
  );
}
