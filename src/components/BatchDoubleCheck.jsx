import React, { useMemo, useState } from "react";
import { Modal, Badge } from "./UIComponents";

// =====================================================================
//  CEK STOK DOBEL DARI EDIT FAKTUR PEMBELIAN
//  Dulu, mengedit faktur pembelian langsung yang lama (batch-nya nggak ketemu)
//  bikin batch BARU dengan qty penuh, padahal barangnya sudah ada di stok.
//  Ciri-cirinya: item faktur menunjuk batch N, dan ada batch "kembar" T
//  (produk sama, no. batch sama / kosong, supplier sama) yang nggak dimiliki
//  faktur pembelian mana pun. Stok yang benar = N + T - qty faktur.
//  Koreksi: kurangi qty faktur dari N dulu, sisanya dari T.
// =====================================================================

const norm = (v) => String(v || "").trim().toLowerCase();

export function findEditDoubles({ batches, pInvoices }) {
  const owned = new Set();
  (pInvoices || []).forEach((pi) => (pi.items || []).forEach((it) => { if (it.batchId) owned.add(it.batchId); }));
  const byId = new Map((batches || []).map((b) => [b.id, b]));
  const usedTwin = new Set();
  const rows = [];
  [...(pInvoices || [])].filter((pi) => pi.isDirect)
    .sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")))
    .forEach((pi) => (pi.items || []).forEach((it, idx) => {
      const n = it.batchId ? byId.get(it.batchId) : null;
      if (!n || n.editDeltaOnly) return;
      const twins = (batches || []).filter((t) => t.id !== n.id && !owned.has(t.id) && !usedTwin.has(t.id) && !t.poId
        && t.productId === n.productId && (!t.supplierId || t.supplierId === pi.supplierId)
        && (norm(t.batchNo) === norm(n.batchNo) || !norm(t.batchNo) || norm(t.batchNo) === "0"));
      if (!twins.length) return;
      const t = twins.find((x) => norm(x.batchNo) === norm(n.batchNo)) || twins[0];
      const qty = Number(it.qty) || 0;
      const now = (Number(n.qty) || 0) + (Number(t.qty) || 0);
      if (now <= 0) return;
      usedTwin.add(t.id);
      rows.push({ key: `${pi.id}-${idx}`, pi, item: it, n, t, qty, now, should: Math.max(0, now - qty) });
    }));
  return rows;
}

export default function BatchDoubleCheck({ onClose, batches, pInvoices, products, suppliers, saveBatches, notify, fmtDate, colorConfig: c, todayISO }) {
  const rows = useMemo(() => findEditDoubles({ batches, pInvoices }), [batches, pInvoices]);
  const [busy, setBusy] = useState(false);
  const pname = (id) => (products || []).find((p) => p.id === id)?.name || "-";
  const unit = (id) => (products || []).find((p) => p.id === id)?.unit || "";
  const sname = (id) => (suppliers || []).find((s) => s.id === id)?.name || "-";
  const src = (b) => (b.sourceType === "opname_awal" ? "opname / import awal" : b.sourceType === "pembelian" ? "pembelian (tanpa faktur)" : "tanpa sumber");

  async function fix(r) {
    if (!confirm(`Koreksi stok ${pname(r.n.productId)}?\n\nStok sekarang ${r.now} ${unit(r.n.productId)} (2 batch) jadi ${r.should} ${unit(r.n.productId)}.\nYang dikurangi = qty faktur ${r.pi.noFaktur} (${r.qty}).`)) return;
    setBusy(true);
    try {
      let left = r.qty;
      const cutN = Math.min(Number(r.n.qty) || 0, left); left -= cutN;
      const cutT = Math.min(Number(r.t.qty) || 0, left);
      const reason = `Koreksi stok dobel edit faktur ${r.pi.noFaktur}`;
      await saveBatches((batches || []).map((b) => {
        if (b.id === r.n.id && cutN) return { ...b, qty: (Number(b.qty) || 0) - cutN, lastAdjustedAt: todayISO(), lastAdjustedReason: reason };
        if (b.id === r.t.id && cutT) return { ...b, qty: (Number(b.qty) || 0) - cutT, lastAdjustedAt: todayISO(), lastAdjustedReason: reason };
        return b;
      }));
      notify(`Stok ${pname(r.n.productId)} dikoreksi jadi ${r.should} ${unit(r.n.productId)}`);
    } finally { setBusy(false); }
  }

  return (
    <Modal title="Cek Stok Dobel dari Edit Faktur Pembelian" onClose={onClose} wide colorConfig={c}>
      <p className="text-xs mb-3" style={{ color: c?.inkSoft }}>
        Barang dari faktur pembelian langsung yang punya <b>2 batch</b>: batch milik faktur, dan batch kembar (produk & no. batch sama) yang nggak dimiliki faktur mana pun.
        Biasanya muncul karena faktur lama diedit dan sistem dulu menambah stok lagi. {rows.length ? <b style={{ color: c?.warn }}>{rows.length} kemungkinan dobel.</b> : <b style={{ color: c?.good }}>Nggak ada yang terdeteksi.</b>}
        {" "}Cocokkan dulu dengan stok fisik di gudang sebelum dikoreksi.
      </p>
      <div className="overflow-x-auto">
        <table className="w-full text-xs min-w-[860px]">
          <thead>
            <tr style={{ background: c?.primarySoft, color: c?.primary }}>
              {["Produk", "Faktur", "Qty Faktur", "Batch milik faktur", "Batch kembar", "Stok sekarang", "Seharusnya", ""].map((h) => <th key={h} className="text-left px-2 py-2 uppercase tracking-wide whitespace-nowrap">{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} style={{ borderTop: `1px solid ${c?.border}`, color: c?.ink }}>
                <td className="px-2 py-2 font-semibold">{pname(r.n.productId)}</td>
                <td className="px-2 py-2 whitespace-nowrap">{r.pi.noFaktur}<div style={{ color: c?.inkSoft }}>{fmtDate(r.pi.date)} · {sname(r.pi.supplierId)}</div></td>
                <td className="px-2 py-2 tabular-nums">{r.qty} {unit(r.n.productId)}</td>
                <td className="px-2 py-2 tabular-nums">{r.n.batchNo || "-"} · {r.n.qty}<div style={{ color: c?.inkSoft }}>terima {fmtDate(r.n.receivedDate)}</div></td>
                <td className="px-2 py-2 tabular-nums">{r.t.batchNo || "-"} · {r.t.qty}<div style={{ color: c?.inkSoft }}>{src(r.t)} · {fmtDate(r.t.receivedDate)}</div></td>
                <td className="px-2 py-2 tabular-nums" style={{ color: c?.warn }}>{r.now}</td>
                <td className="px-2 py-2 tabular-nums font-semibold" style={{ color: c?.good }}>{r.should}</td>
                <td className="px-2 py-2 text-right">
                  <button disabled={busy} onClick={() => fix(r)} className="text-xs font-semibold cursor-pointer whitespace-nowrap" style={{ color: c?.danger }}>Koreksi stok</button>
                </td>
              </tr>
            ))}
            {rows.length === 0 && <tr><td colSpan={8} className="text-center py-6" style={{ color: c?.inkSoft }}>Nggak ada stok dobel yang terdeteksi.</td></tr>}
          </tbody>
        </table>
      </div>
      <p className="text-[11px] mt-3" style={{ color: c?.inkSoft }}>
        Seharusnya = stok kedua batch - qty faktur. Kalau batch kembar ternyata barang dari pembelian lain yang sah (bukan dobel), jangan dikoreksi.
      </p>
    </Modal>
  );
}
