import React, { useMemo, useState } from "react";
import { Download, ChevronDown, ChevronRight, AlertTriangle } from "lucide-react";
import { Card, Button, Field, TextInput, Select } from "../components/UIComponents";
import { daysUntil } from "../dateUtils";

// =====================================================================
//  LAPORAN NILAI STOK
//  Posisi stok SAAT INI (bukan per periode): qty tiap batch x harga modal batch itu.
//  Sama persis dengan angka "Nilai Stok" di dashboard, tapi dirinci per produk,
//  per kategori dan per batch, plus dipisah menurut status batch.
// =====================================================================

const NEAR_DAYS = 90;

// Status satu batch -- urutan prioritas: karantina > expired > mendekati exp > siap jual
export function batchStatus(b) {
  if (b.quarantine) return "karantina";
  if (b.expiryDate) {
    const d = daysUntil(b.expiryDate);
    if (d < 0) return "expired";
    if (d <= NEAR_DAYS) return "near";
  }
  return "ready";
}

const STATUS = {
  ready: { label: "Siap jual", tone: "good" },
  near: { label: `Mendekati exp (≤${NEAR_DAYS} hari)`, tone: "warn" },
  expired: { label: "Sudah expired", tone: "danger" },
  karantina: { label: "Karantina", tone: "inkSoft" },
};
const STATUS_KEYS = ["ready", "near", "expired", "karantina"];

function downloadCSV(filename, headers, rows) {
  const esc = (v) => {
    const t = v == null ? "" : String(v);
    return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
  };
  const body = ["sep=;", headers.map(esc).join(";"), ...rows.map((r) => r.map(esc).join(";"))].join("\r\n");
  const blob = new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function StockValueReport({ products, batches, suppliers, findName, fmtDate, fmtIDR, COLOR }) {
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [onlyIssues, setOnlyIssues] = useState(false);
  const [open, setOpen] = useState(() => new Set());

  // Batch yang ikut dihitung = sama dengan dashboard: semua batch dari produk yang masih ada.
  const rows = useMemo(() => {
    const byId = new Map((products || []).map((p) => [p.id, p]));
    const map = new Map();
    for (const b of batches || []) {
      const p = byId.get(b.productId);
      if (!p) continue;
      const qty = Number(b.qty) || 0;
      if (qty === 0) continue;
      const cost = Number(b.costPrice) || 0;
      const value = qty * cost;
      const st = batchStatus(b);
      const issues = [];
      if (qty < 0) issues.push("Qty minus");
      if (qty > 0 && cost <= 0) issues.push("Harga modal Rp0");
      if (!map.has(p.id)) {
        map.set(p.id, { product: p, qty: 0, value: 0, byStatus: { ready: 0, near: 0, expired: 0, karantina: 0 }, batches: [], issues: 0 });
      }
      const r = map.get(p.id);
      r.qty += qty;
      r.value += value;
      r.byStatus[st] += value;
      r.issues += issues.length ? 1 : 0;
      r.batches.push({ ...b, qty, cost, value, st, issues });
    }
    for (const r of map.values()) {
      r.avgCost = r.qty > 0 ? r.value / r.qty : 0;
      r.batches.sort((a, b) => String(a.expiryDate || "9999").localeCompare(String(b.expiryDate || "9999")));
    }
    return [...map.values()];
  }, [products, batches]);

  const categories = useMemo(() => [...new Set((products || []).map((p) => p.category).filter(Boolean))].sort(), [products]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows
      .filter((r) => category === "ALL" || r.product.category === category)
      .filter((r) => !q || (r.product.name || "").toLowerCase().includes(q) || r.batches.some((b) => (b.batchNo || "").toLowerCase().includes(q)))
      .filter((r) => statusFilter === "ALL" || r.byStatus[statusFilter] !== 0)
      .filter((r) => !onlyIssues || r.issues > 0)
      .sort((a, b) => b.value - a.value);
  }, [rows, search, category, statusFilter, onlyIssues]);

  const sum = (list, f) => list.reduce((s, x) => s + f(x), 0);
  const total = sum(rows, (r) => r.value);
  const totalByStatus = Object.fromEntries(STATUS_KEYS.map((k) => [k, sum(rows, (r) => r.byStatus[k])]));
  const issueBatches = rows.flatMap((r) => r.batches.filter((b) => b.issues.length).map((b) => ({ ...b, productName: r.product.name })));

  const byCategory = useMemo(() => {
    const m = new Map();
    for (const r of rows) {
      const c = r.product.category || "Tanpa kategori";
      if (!m.has(c)) m.set(c, { category: c, sku: 0, qty: 0, value: 0 });
      const x = m.get(c);
      x.sku += 1; x.qty += r.qty; x.value += r.value;
    }
    return [...m.values()].sort((a, b) => b.value - a.value);
  }, [rows]);

  const shownValue = statusFilter === "ALL" ? sum(filtered, (r) => r.value) : sum(filtered, (r) => r.byStatus[statusFilter]);

  function toggle(id) {
    setOpen((prev) => { const n = new Set(prev); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }

  function exportCSV() {
    const headers = ["Produk", "Kategori", "Satuan", "No. Batch", "Exp Date", "Supplier", "Status", "Qty", "Harga Modal", "Nilai Stok", "Catatan"];
    const out = [];
    for (const r of filtered) {
      for (const b of r.batches) {
        if (statusFilter !== "ALL" && b.st !== statusFilter) continue;
        out.push([
          r.product.name, r.product.category || "", r.product.unit || "", b.batchNo || "-", b.expiryDate || "-",
          b.supplierId && findName ? findName(suppliers, b.supplierId) : "",
          STATUS[b.st].label, b.qty, Math.round(b.cost), Math.round(b.value), b.issues.join(", "),
        ]);
      }
    }
    if (!out.length) return;
    downloadCSV(`Nilai_Stok_${new Date().toISOString().slice(0, 10)}.csv`, headers, out);
  }

  const toneColor = (tone) => COLOR[tone] || COLOR.ink;
  const th = "text-left px-3 py-2 text-xs uppercase tracking-wide whitespace-nowrap";
  const td = "px-3 py-2 text-sm";

  return (
    <div className="space-y-4">
      <div className="text-xs" style={{ color: COLOR.inkSoft }}>
        Posisi stok saat ini (filter tanggal tidak berlaku). Nilai = qty tiap batch × harga modal batch itu, sama dengan angka Nilai Stok di dashboard.
      </div>

      {/* Ringkasan */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <Card>
          <div className="text-xs mb-1" style={{ color: COLOR.inkSoft }}>Total nilai stok</div>
          <div className="text-lg font-semibold tabular-nums" style={{ color: COLOR.ink }}>{fmtIDR(total)}</div>
          <div className="text-xs mt-1" style={{ color: COLOR.inkSoft }}>{rows.length} produk</div>
        </Card>
        {STATUS_KEYS.map((k) => (
          <button key={k} type="button" onClick={() => setStatusFilter(statusFilter === k ? "ALL" : k)} className="text-left cursor-pointer">
            <Card style={{ borderColor: statusFilter === k ? toneColor(STATUS[k].tone) : COLOR.border }}>
              <div className="text-xs mb-1" style={{ color: COLOR.inkSoft }}>{STATUS[k].label}</div>
              <div className="text-lg font-semibold tabular-nums" style={{ color: toneColor(STATUS[k].tone) }}>{fmtIDR(totalByStatus[k])}</div>
              <div className="text-xs mt-1" style={{ color: COLOR.inkSoft }}>{total ? ((totalByStatus[k] / total) * 100).toFixed(1) : "0.0"}% dari total</div>
            </Card>
          </button>
        ))}
      </div>

      {issueBatches.length > 0 && (
        <Card style={{ borderColor: COLOR.warn }}>
          <div className="flex items-start gap-2">
            <AlertTriangle size={16} style={{ color: COLOR.warn }} className="shrink-0 mt-0.5" />
            <div className="text-sm" style={{ color: COLOR.ink }}>
              <strong>{issueBatches.length} batch datanya janggal</strong> ({issueBatches.filter((b) => b.issues.includes("Harga modal Rp0")).length} harga modal Rp0, {issueBatches.filter((b) => b.issues.includes("Qty minus")).length} qty minus).
              Batch seperti ini bikin nilai stok nggak akurat. Cek lewat tombol "Hanya data janggal" di bawah, lalu perbaiki harga modal / qty-nya di menu Stok &amp; Batch.
            </div>
          </div>
        </Card>
      )}

      {/* Per kategori */}
      <Card>
        <div className="text-sm font-semibold mb-2" style={{ color: COLOR.ink }}>Per kategori</div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[480px]">
            <thead><tr style={{ color: COLOR.inkSoft, borderBottom: `1px solid ${COLOR.border}` }}>
              <th className={th}>Kategori</th><th className={th + " text-right"}>Produk</th><th className={th + " text-right"}>Qty</th><th className={th + " text-right"}>Nilai Stok</th><th className={th + " text-right"}>Porsi</th>
            </tr></thead>
            <tbody>
              {byCategory.map((c) => (
                <tr key={c.category} onClick={() => setCategory(category === c.category ? "ALL" : c.category)} className="cursor-pointer" style={{ borderBottom: `1px solid ${COLOR.border}`, background: category === c.category ? COLOR.primarySoft : "transparent" }}>
                  <td className={td} style={{ color: COLOR.ink }}>{c.category}</td>
                  <td className={td + " text-right tabular-nums"} style={{ color: COLOR.ink }}>{c.sku}</td>
                  <td className={td + " text-right tabular-nums"} style={{ color: COLOR.ink }}>{c.qty.toLocaleString("id-ID")}</td>
                  <td className={td + " text-right tabular-nums font-semibold"} style={{ color: COLOR.ink }}>{fmtIDR(c.value)}</td>
                  <td className={td + " text-right tabular-nums"} style={{ color: COLOR.inkSoft }}>{total ? ((c.value / total) * 100).toFixed(1) : "0.0"}%</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {/* Filter */}
      <Card className="no-print">
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-3 items-end">
          <Field label="Cari produk / no. batch">
            <TextInput value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Nama produk atau no. batch..." />
          </Field>
          <Field label="Kategori">
            <Select value={category} onChange={(e) => setCategory(e.target.value)}>
              <option value="ALL">Semua kategori</option>
              {categories.map((c) => <option key={c} value={c}>{c}</option>)}
            </Select>
          </Field>
          <Field label="Status batch">
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="ALL">Semua status</option>
              {STATUS_KEYS.map((k) => <option key={k} value={k}>{STATUS[k].label}</option>)}
            </Select>
          </Field>
          <div className="flex gap-2 flex-wrap">
            <Button variant={onlyIssues ? "primary" : "secondary"} onClick={() => setOnlyIssues((v) => !v)}>
              <AlertTriangle size={14} /> Hanya data janggal
            </Button>
            <Button variant="secondary" onClick={exportCSV}><Download size={14} /> CSV</Button>
          </div>
        </div>
      </Card>

      {/* Per produk */}
      <Card>
        <div className="flex items-baseline justify-between gap-3 mb-2 flex-wrap">
          <div className="text-sm font-semibold" style={{ color: COLOR.ink }}>Per produk <span className="font-normal" style={{ color: COLOR.inkSoft }}>· {filtered.length} produk · klik baris untuk lihat batch</span></div>
          <div className="text-sm tabular-nums" style={{ color: COLOR.ink }}>Total tampil: <strong>{fmtIDR(shownValue)}</strong></div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px]">
            <thead><tr style={{ color: COLOR.inkSoft, borderBottom: `1px solid ${COLOR.border}` }}>
              <th className={th}>Produk</th><th className={th}>Kategori</th><th className={th + " text-right"}>Qty</th>
              <th className={th + " text-right"}>Modal rata-rata</th><th className={th + " text-right"}>Nilai Stok</th><th className={th}>Status</th>
            </tr></thead>
            <tbody>
              {filtered.length === 0 && (
                <tr><td colSpan={6} className={td + " text-center"} style={{ color: COLOR.inkSoft }}>Tidak ada produk yang cocok.</td></tr>
              )}
              {filtered.map((r) => {
                const isOpen = open.has(r.product.id);
                const flags = STATUS_KEYS.filter((k) => k !== "ready" && r.byStatus[k] !== 0);
                return (
                  <React.Fragment key={r.product.id}>
                    <tr onClick={() => toggle(r.product.id)} className="cursor-pointer" style={{ borderBottom: `1px solid ${COLOR.border}` }}>
                      <td className={td} style={{ color: COLOR.ink }}>
                        <span className="inline-flex items-center gap-1.5">
                          {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          {r.product.name}
                          {r.issues > 0 && <AlertTriangle size={13} style={{ color: COLOR.warn }} />}
                        </span>
                      </td>
                      <td className={td} style={{ color: COLOR.inkSoft }}>{r.product.category || "-"}</td>
                      <td className={td + " text-right tabular-nums"} style={{ color: COLOR.ink }}>{r.qty.toLocaleString("id-ID")} {r.product.unit || ""}</td>
                      <td className={td + " text-right tabular-nums"} style={{ color: COLOR.ink }}>{fmtIDR(r.avgCost)}</td>
                      <td className={td + " text-right tabular-nums font-semibold"} style={{ color: COLOR.ink }}>{fmtIDR(r.value)}</td>
                      <td className={td}>
                        <div className="flex flex-wrap gap-1">
                          {flags.length === 0 && <span className="text-xs" style={{ color: COLOR.good }}>Siap jual</span>}
                          {flags.map((k) => (
                            <span key={k} className="text-xs px-1.5 py-0.5 rounded" style={{ color: toneColor(STATUS[k].tone), border: `1px solid ${toneColor(STATUS[k].tone)}` }}>
                              {STATUS[k].label.split(" (")[0]}: {fmtIDR(r.byStatus[k])}
                            </span>
                          ))}
                        </div>
                      </td>
                    </tr>
                    {isOpen && (
                      <tr style={{ background: COLOR.cardSoft || COLOR.bg }}>
                        <td colSpan={6} className="px-3 py-2">
                          <table className="w-full">
                            <thead><tr style={{ color: COLOR.inkSoft }}>
                              <th className={th}>No. Batch</th><th className={th}>Exp</th><th className={th}>Supplier</th><th className={th}>Status</th>
                              <th className={th + " text-right"}>Qty</th><th className={th + " text-right"}>Harga Modal</th><th className={th + " text-right"}>Nilai</th>
                            </tr></thead>
                            <tbody>
                              {r.batches.map((b) => (
                                <tr key={b.id} style={{ borderTop: `1px solid ${COLOR.border}` }}>
                                  <td className={td} style={{ color: COLOR.ink }}>{b.batchNo || "-"}</td>
                                  <td className={td} style={{ color: COLOR.ink }}>{b.expiryDate ? (fmtDate ? fmtDate(b.expiryDate) : b.expiryDate) : "-"}</td>
                                  <td className={td} style={{ color: COLOR.inkSoft }}>{b.supplierId && findName ? findName(suppliers, b.supplierId) : "-"}</td>
                                  <td className={td} style={{ color: toneColor(STATUS[b.st].tone) }}>{STATUS[b.st].label}</td>
                                  <td className={td + " text-right tabular-nums"} style={{ color: b.qty < 0 ? COLOR.danger : COLOR.ink }}>{b.qty.toLocaleString("id-ID")}</td>
                                  <td className={td + " text-right tabular-nums"} style={{ color: b.cost <= 0 ? COLOR.warn : COLOR.ink }}>{fmtIDR(b.cost)}</td>
                                  <td className={td + " text-right tabular-nums"} style={{ color: COLOR.ink }}>
                                    {fmtIDR(b.value)}
                                    {b.issues.length > 0 && <div className="text-xs" style={{ color: COLOR.warn }}>{b.issues.join(", ")}</div>}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
