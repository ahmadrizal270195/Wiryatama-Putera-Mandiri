import React, { useState } from "react";
import { Card, Field, TextInput, Select } from "../components/UIComponents";
import { PrintArea, DocHeader, SignatureRow } from "../print";
import { buildCollectionList } from "../collection";

export default function CollectionList({ invoices, sos, customers, sisaOf, today, fmtIDR, fmtDate, COLOR }) {
  const [dueUntil, setDueUntil] = useState(today);
  const [category, setCategory] = useState("all");
  const [salesName, setSalesName] = useState("");

  const sections = buildCollectionList({ invoices, sos, customers, sisaOf, today, dueUntil })
    .filter((s) => category === "all" || s.id === category);
  const total = sections.reduce((s, c) => s + c.total, 0);
  const count = sections.reduce((s, c) => s + c.count, 0);

  return (
    <div>
      <Card className="mb-4 no-print !p-3" colorConfig={COLOR}>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <Field label="Jatuh tempo sampai (kosong = semua)" colorConfig={COLOR}>
            <TextInput type="date" value={dueUntil} onChange={(e) => setDueUntil(e.target.value)} colorConfig={COLOR} />
          </Field>
          <Field label="Kategori" colorConfig={COLOR}>
            <Select value={category} onChange={(e) => setCategory(e.target.value)} colorConfig={COLOR}>
              <option value="all">Semua (dipisah per kategori)</option>
              <option value="instansi">Instansi (Pemungut)</option>
              <option value="pribadi">Pribadi (Bukan Pemungut)</option>
            </Select>
          </Field>
          <Field label="Nama sales (opsional)" colorConfig={COLOR}>
            <TextInput value={salesName} onChange={(e) => setSalesName(e.target.value)} placeholder="Yang membawa faktur" colorConfig={COLOR} />
          </Field>
        </div>
      </Card>

      {count === 0 ? (
        <div className="text-center py-8 text-sm" style={{ color: COLOR.inkSoft }}>Tidak ada tagihan sesuai pilihan ini.</div>
      ) : (
        <PrintArea id="print-daftar-tagihan" docTitle="Daftar Tagihan">
          <DocHeader title="Daftar Tagihan" subtitle={`Dicetak ${fmtDate(today)} · ${dueUntil ? `jatuh tempo s/d ${fmtDate(dueUntil)}` : "semua belum lunas"} · tempo 1 bulan`} />
          <div className="mb-3">Sales: <b>{salesName || "........................"}</b></div>
          {sections.map((sec) => (
            <div key={sec.id} className="mb-6">
              <div className="text-sm font-bold uppercase mb-1">Kategori {sec.label} ({sec.count} faktur)</div>
              <table className="w-full text-xs border-collapse">
                <thead>
                  <tr className="border-b-2 border-gray-800">
                    {["No. Faktur", "Tgl Faktur", "Jatuh Tempo", "Telat", "Sisa Tagihan", "Dibawa", "Keterangan"].map((h) => (
                      <th key={h} className="py-1 px-2 text-left font-bold">{h}</th>
                    ))}
                  </tr>
                </thead>
                {sec.groups.map((g) => (
                  <tbody key={g.key}>
                    <tr className="border-b">
                      <td colSpan={7} className="py-1 px-2">
                        <b>{g.name}</b>{[g.address, g.contact].filter(Boolean).map((x) => ` · ${x}`).join("")}
                      </td>
                    </tr>
                    {g.rows.map((r) => (
                      <tr key={r.inv.id} className="border-b">
                        <td className="py-1 px-2 tabular-nums">{r.inv.noFaktur}</td>
                        <td className="py-1 px-2 tabular-nums">{fmtDate(r.inv.date)}</td>
                        <td className="py-1 px-2 tabular-nums">{fmtDate(r.due)}</td>
                        <td className="py-1 px-2 tabular-nums">{r.late > 0 ? `${r.late} hr` : "-"}</td>
                        <td className="py-1 px-2 tabular-nums text-right">{fmtIDR(r.sisa)}</td>
                        <td className="py-1 px-2">☐</td>
                        <td className="py-1 px-2 w-40"></td>
                      </tr>
                    ))}
                    <tr className="border-b">
                      <td colSpan={4} className="py-1 px-2 text-right">Subtotal {g.name}</td>
                      <td className="py-1 px-2 tabular-nums text-right font-bold">{fmtIDR(g.total)}</td>
                      <td colSpan={2}></td>
                    </tr>
                  </tbody>
                ))}
              </table>
              <div className="text-right font-bold mt-1">Total {sec.label}: {fmtIDR(sec.total)}</div>
            </div>
          ))}
          <div className="text-right text-sm font-bold border-t-2 border-gray-800 pt-1">Grand Total ({count} faktur): {fmtIDR(total)}</div>
          <SignatureRow cols={[{ label: "Diserahkan oleh (Finance)," }, { label: "Dibawa oleh (Sales),", name: salesName }, { label: "Diterima kembali," }]} />
        </PrintArea>
      )}
    </div>
  );
}
