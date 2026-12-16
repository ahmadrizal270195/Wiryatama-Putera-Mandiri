import React, { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { Card, Field, Select, TextInput, Button } from "../components/UIComponents";
import { PrintArea, DocHeader, SignatureRow } from "../print";
import { AGING_BUCKETS, buildArRecap, bucketLabel } from "../arAging";

// Rekap piutang per customer (umur piutang) untuk dilihat & dicetak dari Finance > Piutang.
// rows = daftar piutang yang SAMA dengan tab Daftar Piutang: [{ inv, sisa, custId, custName }]
export default function ArRecap({ rows, today, fmtIDR, fmtDate, COLOR }) {
  const [customerId, setCustomerId] = useState("ALL");
  const [bucket, setBucket] = useState("ALL");
  const [withDetail, setWithDetail] = useState(true);
  const [query, setQuery] = useState("");

  const customerOptions = useMemo(() => {
    const m = new Map();
    (rows || []).forEach((r) => { if ((Number(r.sisa) || 0) > 0) m.set(r.custId || "__unknown__", r.custName || "-"); });
    return [...m.entries()].sort((a, b) => String(a[1]).localeCompare(String(b[1])));
  }, [rows]);

  const { groups, grand } = useMemo(() => buildArRecap(rows, { today, customerId, bucket, query }), [rows, today, customerId, bucket, query]);
  // Ekspor CSV: satu baris per faktur (sesuai filter yang sedang tampil)
  const exportCSV = () => {
    const esc = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const header = ["No. Faktur", "Pelanggan", "Tanggal Faktur", "Umur (Hari)", "Status Aging", "Sisa Piutang"];
    const lines = [header.map(esc).join(",")];
    groups.forEach((g) => g.invoices.forEach((x) => {
      lines.push([esc(x.inv.noFaktur), esc(g.name), esc(fmtDate(x.inv.date)), x.age, esc(bucketLabel(x.bucket)), x.sisa].join(","));
    }));
    const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `Rekap_Piutang_per_Customer_${today}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };
  const money = (v) => (v ? fmtIDR(v) : "-");
  const cols = ["Pelanggan / No. Faktur", "Tgl Faktur", "Umur", ...AGING_BUCKETS.map((b) => b.label), "Total"];
  const filterNote = [
    customerId !== "ALL" ? `pelanggan: ${customerOptions.find(([id]) => id === customerId)?.[1] || "-"}` : null,
    bucket !== "ALL" ? `umur: ${AGING_BUCKETS.find((b) => b.id === bucket)?.label}` : null,
    query.trim() ? `cari: ${query.trim()}` : null,
  ].filter(Boolean).join(" · ");

  return (
    <div>
      <Card className="mb-4 no-print !p-3" colorConfig={COLOR}>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 items-end">
          <Field label="Cari Faktur / Pelanggan" colorConfig={COLOR}>
            <TextInput value={query} onChange={(e) => setQuery(e.target.value)} placeholder="No. faktur / nama pelanggan..." colorConfig={COLOR} />
          </Field>
          <Field label="Pelanggan" colorConfig={COLOR}>
            <Select value={customerId} onChange={(e) => setCustomerId(e.target.value)} colorConfig={COLOR}>
              <option value="ALL">Semua Pelanggan</option>
              {customerOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </Select>
          </Field>
          <Field label="Umur Piutang" colorConfig={COLOR}>
            <Select value={bucket} onChange={(e) => setBucket(e.target.value)} colorConfig={COLOR}>
              <option value="ALL">Semua Umur</option>
              {AGING_BUCKETS.map((b) => <option key={b.id} value={b.id}>{b.label}</option>)}
            </Select>
          </Field>
          <label className="flex items-center gap-2 text-sm pb-2 cursor-pointer" style={{ color: COLOR.ink }}>
            <input type="checkbox" checked={withDetail} onChange={(e) => setWithDetail(e.target.checked)} />
            Sertakan rincian faktur
          </label>
        </div>
        <div className="flex justify-end mt-3">
          <Button onClick={exportCSV} variant="ghost" colorConfig={COLOR}><Download size={15} /> Export CSV</Button>
        </div>
      </Card>

      {grand.count === 0 ? (
        <div className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada piutang sesuai pilihan ini.</div>
      ) : (
        <PrintArea id="print-rekap-piutang" docTitle="Rekap Piutang per Customer">
          <DocHeader title="Rekap Piutang per Customer" subtitle={`Per ${fmtDate(today)} · umur dihitung dari tanggal faktur${filterNote ? ` · ${filterNote}` : ""}`} />
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="border-b-2 border-gray-800">
                {cols.map((h, i) => (
                  <th key={h} className={`py-1 px-2 font-bold ${i < 3 ? "text-left" : "text-right"}`}>{h}</th>
                ))}
              </tr>
            </thead>
            {groups.map((g) => (
              <tbody key={g.key}>
                <tr className="border-b border-gray-400">
                  <td className="py-1 px-2 font-bold" colSpan={3}>{g.name} <span className="font-normal">({g.count} faktur)</span></td>
                  {AGING_BUCKETS.map((b) => <td key={b.id} className="py-1 px-2 tabular-nums text-right font-bold">{money(g.buckets[b.id])}</td>)}
                  <td className="py-1 px-2 tabular-nums text-right font-bold">{fmtIDR(g.total)}</td>
                </tr>
                {withDetail && g.invoices.map((x) => (
                  <tr key={x.inv.id} className="border-b">
                    <td className="py-0.5 px-2 pl-6 tabular-nums">{x.inv.noFaktur}</td>
                    <td className="py-0.5 px-2 tabular-nums">{fmtDate(x.inv.date)}</td>
                    <td className="py-0.5 px-2 tabular-nums">{x.age} hari</td>
                    {AGING_BUCKETS.map((b) => <td key={b.id} className="py-0.5 px-2 tabular-nums text-right">{x.bucket === b.id ? fmtIDR(x.sisa) : ""}</td>)}
                    <td className="py-0.5 px-2 tabular-nums text-right">{fmtIDR(x.sisa)}</td>
                  </tr>
                ))}
              </tbody>
            ))}
            <tfoot>
              <tr className="border-t-2 border-gray-800">
                <td className="py-1 px-2 font-bold" colSpan={3}>TOTAL ({groups.length} pelanggan · {grand.count} faktur)</td>
                {AGING_BUCKETS.map((b) => <td key={b.id} className="py-1 px-2 tabular-nums text-right font-bold">{money(grand.buckets[b.id])}</td>)}
                <td className="py-1 px-2 tabular-nums text-right font-bold">{fmtIDR(grand.total)}</td>
              </tr>
            </tfoot>
          </table>
          <SignatureRow cols={[{ label: "Dibuat oleh (Finance)," }, { label: "Diperiksa," }]} />
        </PrintArea>
      )}
    </div>
  );
}
