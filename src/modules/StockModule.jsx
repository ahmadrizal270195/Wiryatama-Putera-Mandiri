import React, { useState, useMemo, useRef } from "react";
import { Upload, Search, Download, Edit2 } from "lucide-react";
import { Eyebrow, Badge, Button, Modal, Field, TextInput, Select, ResponsiveTable } from "../components/UIComponents";
import DisposalPanel from "./DisposalPanel";
import SearchableSelect from "../components/SearchableSelect";
import BatchDoubleCheck from "../components/BatchDoubleCheck";
import { isValidISODate } from "../fefo";

export default function StockView(props) {
  const { 
    products, batches, saveBatches, suppliers, stockByProduct, 
    invoices, deliveryNotes, pInvoices, notify, findName, colorConfig, uid, todayISO, daysUntil, 
    urgencyOf, fmtDate, fmtIDR, CATEGORIES, disposals, saveDisposals, COMPANY_PROFILE
  } = props;

  const [modalImport, setModalImport] = useState(false);
  const [doubleCheck, setDoubleCheck] = useState(false);
  const [sourceType, setSourceType] = useState("opname_awal");
  const [selectedSupplierId, setSelectedSupplierId] = useState("");
  const [parsedData, setParsedData] = useState([]);
  const fileInputRef = useRef(null);

  const [search, setSearch] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("ALL");
  const [statusFilter, setStatusFilter] = useState("ALL");
  // Batch yang qty-nya sudah 0 disembunyikan dari tampilan (datanya tetap disimpan
  // karena nyimpen harga modal / HPP penjualan lama)
  const [showEmptyBatches, setShowEmptyBatches] = useState(false);

  // --- STATE PENYESUAIAN STOK BATCH (DENGAN AUDIT TRAIL) ---
  const [editBatchModal, setEditBatchModal] = useState(null);
  const [editQty, setEditQty] = useState("");
  const [adjustReason, setAdjustReason] = useState("");

  const [editCost, setEditCost] = useState("");
  function openEditBatch(batch) {
    setEditBatchModal(batch);
    setEditCost("");
    setEditQty(batch.qty);
    setAdjustReason("");
  }

  // SIMPAN PENYESUAIAN QTY BATCH (WAJIB ALASAN)
  async function handleSaveBatchQty() {
    const newQty = Number(editQty);
    if (isNaN(newQty) || newQty < 0) {
      return notify("Jumlah stok tidak valid", "danger");
    }
    if (!adjustReason.trim()) {
      return notify("Alasan penyesuaian stok wajib diisi untuk audit log!", "danger");
    }

    // Harga pokok hanya boleh diisi kalau batch ini belum punya (0), dan tercatat di costLog
    const costMissing = !(Number(editBatchModal.costPrice) > 0);
    const newCost = costMissing ? Number(editCost) || 0 : 0;
    if (costMissing && editCost !== "" && newCost <= 0) return notify("Harga pokok harus lebih dari 0", "danger");

    const updatedBatches = (batches || []).map((b) =>
      b.id === editBatchModal.id 
        ? { 
            ...b, 
            qty: newQty,
            ...(newCost > 0 ? { costPrice: newCost, costLog: [...(b.costLog || []), { id: uid(), date: todayISO(), from: Number(b.costPrice) || 0, to: newCost, reason: adjustReason.trim() }] } : {}),
            adjustLog: [...(b.adjustLog || []), { id: uid(), date: todayISO(), delta: newQty - (Number(b.qty) || 0), reason: adjustReason.trim() }],
            lastAdjustedAt: todayISO(),
            lastAdjustedReason: adjustReason.trim()
          } 
        : b
    );

    await saveBatches(updatedBatches);
    notify(`Stok batch ${editBatchModal.batchNo || "tanpa no"} disesuaikan menjadi ${newQty} (Alasan: ${adjustReason.trim()})`);
    setEditBatchModal(null);
    setAdjustReason("");
  }

  // HAPUS BATCH DENGAN PROTEKSI INTEGRITAS TRANSAKSI
  async function handleDeleteBatch(batchId) {
    // Check if batch is linked to any sales invoice items
    // Batch dipakai penjualan tercatat di allocations (faktur langsung & Surat Jalan)
    const usedIn = (docs) => (docs || []).some((d) =>
      (d.items || []).some((it) => it.batchId === batchId || (it.allocations || []).some((a) => a.batchId === batchId))
    );
    const isUsedInSales = usedIn(invoices) || usedIn(deliveryNotes);

    if (isUsedInSales) {
      return notify("Gagal Hapus: Batch ini sudah memiliki riwayat Penjualan. Silakan ubah Qty menjadi 0 jika ingin mengosongkan stok.", "danger");
    }

    if (!confirm("Yakin ingin menghapus data batch ini? Riwayat batch akan dihapus permanen.")) return;

    const updatedBatches = (batches || []).filter((b) => b.id !== batchId);
    await saveBatches(updatedBatches);
    notify("Batch berhasil dihapus");
    if (editBatchModal && editBatchModal.id === batchId) setEditBatchModal(null);
  }

// FUNGSI EKSPOR DATA STOK KE CSV
  function exportStockCSV() {
    if (!products || products.length === 0) {
      return notify("Tidak ada data produk untuk diekspor", "warn");
    }

    const headers = ["Nama Produk", "Kategori", "Satuan", "Total Stok", "No. Batch", "Exp Date", "Qty Batch", "Asal Stok"];
    const rows = [];

    (products || []).forEach((prod) => {
      const prodBatches = (batches || []).filter((b) => b.productId === prod.id && b.qty > 0);
      const totalStock = (batches || []).reduce((sum, b) => b.productId === prod.id ? sum + (Number(b.qty) || 0) : sum, 0);

      if (prodBatches.length > 0) {
        prodBatches.forEach((b) => {
          rows.push([
            `"${prod.name.replace(/"/g, '""')}"`,
            `"${(prod.category || "").replace(/"/g, '""')}"`,
            `"${prod.unit || ""}"`,
            totalStock,
            `"${b.batchNo || "-"}"`,
            b.expiryDate || "-",
            b.qty || 0,
            b.sourceType === "opname_awal" ? "Opname Awal" : "Pembelian"
          ]);
        });
      } else {
        // Jika produk tidak punya batch aktif (stok 0)
        rows.push([
          `"${prod.name.replace(/"/g, '""')}"`,
          `"${(prod.category || "").replace(/"/g, '""')}"`,
          `"${prod.unit || ""}"`,
          0,
          "-",
          "-",
          0,
          "-"
        ]);
      }
    });

    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + [headers.join(","), ...rows.map(r => r.join(","))].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Data_Stok_Batch_${todayISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    
    notify("Data stok berhasil diunduh!");
  }

  function downloadCSVTemplate() {
    const headers = ["Nama Produk", "No Batch", "Tanggal Expiry (YYYY-MM-DD)", "Jumlah Qty", "Harga Beli per Satuan"];
    const exampleRow1 = ["Paracetamol 500mg", "BCH-2026-001", "2027-12-31", "100", "5000"];
    const exampleRow2 = ["Amoxicillin 500mg", "BCH-2026-002", "2026-10-15", "50", "12000"];
    
    const csvContent = "data:text/csv;charset=utf-8,\uFEFF" + [headers.join(","), exampleRow1.join(","), exampleRow2.join(",")].join("\n");
    const encodedUri = encodeURI(csvContent);
    const link = document.createElement("a");
    link.setAttribute("href", encodedUri);
    link.setAttribute("download", `Template_Import_Stok_Opname_${todayISO()}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  }

  function handleFileUpload(e) {
    const file = e.target.files[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      parseCSV(event.target.result);
    };
    reader.readAsText(file);
  }

  function parseCSV(text) {
    const lines = text.split("\n").map(l => l.trim()).filter(l => l.length > 0);
    if (lines.length < 2) {
      return notify("File CSV kosong atau format tidak sesuai", "warn");
    }

    const rows = [];
    for (let i = 1; i < lines.length; i++) {
      const cols = lines[i].split(",").map(c => c.replace(/^["']|["']$/g, "").trim());
      if (cols.length >= 4) {
        const [prodName, batchNo, expiryDate, qty, costPrice] = cols;
        const matchedProduct = (products || []).find(p => p.name.toLowerCase().trim() === (prodName || "").toLowerCase().trim());
        
        rows.push({
          rawProductName: prodName,
          productId: matchedProduct ? matchedProduct.id : "",
          batchNo: batchNo || `BATCH-OP-${Date.now().toString().slice(-4)}`,
          expiryDate: expiryDate || "",
          qty: Number(qty) || 0,
          costPrice: Number(costPrice) || 0,
          // ED wajib terisi dengan format YYYY-MM-DD (dulu kosong otomatis jadi hari ini, sehingga batch tampak kedaluwarsa)
          edValid: isValidISODate(expiryDate),
          isValid: !!matchedProduct && Number(qty) > 0 && isValidISODate(expiryDate)
        });
      }
    }
    setParsedData(rows);
  }

  async function submitImport() {
    if (parsedData.length === 0) return notify("Belum ada data valid untuk di-import", "danger");

    const invalidItems = parsedData.filter(d => !d.isValid);
    if (invalidItems.length > 0) {
      if (!confirm(`Terdapat ${invalidItems.length} baris yang tidak valid (produk tidak cocok dengan master, qty kosong, atau tanggal expiry kosong/bukan format YYYY-MM-DD). Baris tersebut akan dilewati. Lanjutkan?`)) {
        return;
      }
    }

    const validItems = parsedData.filter(d => d.isValid);
    const expiredCount = validItems.filter(d => d.expiryDate < todayISO()).length;
    if (expiredCount > 0 && !confirm(`${expiredCount} baris sudah kedaluwarsa. Batch kedaluwarsa tetap masuk stok tetapi tidak bisa dijual (hanya bisa dimusnahkan). Lanjutkan?`)) return;
    if (validItems.length === 0) return notify("Tidak ada produk valid untuk di-import", "danger");

    const newBatches = validItems.map(item => ({
      id: uid(),
      productId: item.productId,
      batchNo: item.batchNo,
      expiryDate: item.expiryDate,
      qty: item.qty,
      costPrice: item.costPrice,
      receivedDate: todayISO(),
      sourceType: sourceType,
      supplierId: sourceType === "pembelian" ? selectedSupplierId : null,
    }));

    await saveBatches([...(batches || []), ...newBatches]);
    notify(`Berhasil meng-import ${newBatches.length} batch stok opname/awal baru`);
    setModalImport(false);
    setParsedData([]);
  }

  const filteredProducts = useMemo(() => {
    return (products || []).filter((p) => {
      const s = stockByProduct[p.id] || { qty: 0, batches: [] };
      
      const matchesSearch = p.name.toLowerCase().includes(search.toLowerCase()) || 
                            p.category.toLowerCase().includes(search.toLowerCase());

      const matchesCategory = categoryFilter === "ALL" || p.category === categoryFilter;

      let matchesStatus = true;
      if (statusFilter === "HAS_STOCK") {
        matchesStatus = s.qty > 0;
      } else if (statusFilter === "NO_STOCK") {
        matchesStatus = s.qty === 0;
      } else if (statusFilter === "NEAR_EXPIRY") {
        matchesStatus = (s.batches || []).some((b) => b.qty > 0 && daysUntil(b.expiryDate) >= 0 && daysUntil(b.expiryDate) <= 90);
      } else if (statusFilter === "EXPIRED") {
        matchesStatus = (s.batches || []).some((b) => b.qty > 0 && daysUntil(b.expiryDate) < 0);
      }

      return matchesSearch && matchesCategory && matchesStatus;
    });
  }, [products, stockByProduct, search, categoryFilter, statusFilter, daysUntil]);

  return (
    <div>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-2">
        <div>
          <Eyebrow>Traceability</Eyebrow>
          <h2 className="text-xl font-semibold" style={{ color: colorConfig?.ink }}>Stok & Batch</h2>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* TOMBOL EKSPOR DITAMBAHKAN DI SINI */}
          <Button onClick={exportStockCSV} variant="secondary" colorConfig={colorConfig}>
            <Download size={15} /> Export Data Stok
          </Button>
          <Button onClick={() => setModalImport(true)} colorConfig={colorConfig}>
            <Upload size={15} /> Import Stock / Opname
          </Button>
          <Button onClick={() => setDoubleCheck(true)} variant="ghost" colorConfig={colorConfig}>
            <Search size={15} /> Cek Stok Dobel
          </Button>
        </div>
      </div>
      {doubleCheck && (
        <BatchDoubleCheck onClose={() => setDoubleCheck(false)} batches={batches} pInvoices={pInvoices} products={products} suppliers={suppliers}
          saveBatches={saveBatches} notify={notify} fmtDate={fmtDate} colorConfig={colorConfig} todayISO={todayISO} />
      )}

      <DisposalPanel {...{ products, batches, saveBatches, disposals, saveDisposals, notify, uid, todayISO, fmtDate, fmtIDR, COMPANY_PROFILE }} colorConfig={colorConfig} />

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 mb-4">
        <div className="relative">
          <Search size={14} className="absolute left-3 top-2.5" color={colorConfig?.inkSoft} />
          <TextInput
            placeholder="Cari produk / kategori..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-8"
            colorConfig={colorConfig}
          />
        </div>

        <div>
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} colorConfig={colorConfig}>
            <option value="ALL">Semua Kategori Produk</option>
            {[...(CATEGORIES || []), ...[...new Set((products || []).map((p) => p.category).filter((c) => c && !(CATEGORIES || []).includes(c)))]].map((c) => (
              <option key={c} value={c}>{c}</option>
            ))}
          </Select>
        </div>

        <div>
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} colorConfig={colorConfig}>
            <option value="ALL">Semua Status Stok</option>
            <option value="HAS_STOCK">Ada Stok (Ready)</option>
            <option value="NO_STOCK">Stok Kosong</option>
            <option value="NEAR_EXPIRY">Mendekati Expired (&lt;90 Hari)</option>
            <option value="EXPIRED">Sudah Kedaluwarsa</option>
          </Select>
        </div>
      </div>
      <label className="flex items-center gap-2 text-xs mb-3 cursor-pointer select-none w-fit" style={{ color: colorConfig?.inkSoft }}>
        <input type="checkbox" checked={showEmptyBatches} onChange={(e) => setShowEmptyBatches(e.target.checked)} />
        Tampilkan juga batch yang sudah habis (qty 0)
      </label>

      <ResponsiveTable minWidth={750} colorConfig={colorConfig}>
        <thead>
          <tr style={{ background: colorConfig?.primarySoft }}>
            <th className="text-left px-4 py-2 font-semibold text-xs uppercase tracking-wide" style={{ color: colorConfig?.primary }}>NAMA PRODUK</th>
            <th className="text-left px-4 py-2 font-semibold text-xs uppercase tracking-wide" style={{ color: colorConfig?.primary }}>KATEGORI</th>
            <th className="text-left px-4 py-2 font-semibold text-xs uppercase tracking-wide" style={{ color: colorConfig?.primary }}>SATUAN</th>
            <th className="text-left px-4 py-2 font-semibold text-xs uppercase tracking-wide" style={{ color: colorConfig?.primary }}>TOTAL STOK</th>
            <th className="text-left px-4 py-2 font-semibold text-xs uppercase tracking-wide" style={{ color: colorConfig?.primary }}>RINCIAN BATCH & EXPIRY FEFO</th>
          </tr>
        </thead>
        <tbody>
          {filteredProducts.map((p) => {
            const s = stockByProduct[p.id] || { qty: 0, batches: [] };
            const allBatches = [...(s.batches || [])].sort((a, b) => new Date(a.expiryDate) - new Date(b.expiryDate));
            const sortedBatches = showEmptyBatches ? allBatches : allBatches.filter((b) => Number(b.qty) > 0);
            const hiddenEmpty = allBatches.length - sortedBatches.length;

            return (
              <tr key={p.id} style={{ borderTop: `1px solid ${colorConfig?.border}` }}>
                <td className="px-4 py-2.5 font-medium" style={{ color: colorConfig?.ink }}>{p.name}</td>
                <td className="px-4 py-2.5" style={{ color: colorConfig?.inkSoft }}>{p.category}</td>
                <td className="px-4 py-2.5 tabular-nums text-xs" style={{ color: colorConfig?.inkSoft }}>{p.unit}</td>
                <td className="px-4 py-2.5">
                  <Badge tone={s.qty < (p.minStock || 0) ? "warn" : s.qty === 0 ? "danger" : "good"} colorConfig={colorConfig}>
                    {s.qty} {p.unit}
                  </Badge>
                </td>
                <td className="px-4 py-2.5">
                  {sortedBatches.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {sortedBatches.map((b) => {
                        const u = urgencyOf(b.expiryDate);
                        const isOpname = b.sourceType === "opname_awal";
                        return (
                          <span
                            key={b.id}
                            className="batch-chip text-[10px] tabular-nums px-2.5 py-1 rounded-lg border flex items-center gap-1.5 transition-colors shadow-2xs"
                            style={{ 
                              borderColor: colorConfig?.border, 
                              background: colorConfig?.cardSoft, 
                              color: colorConfig?.ink,
                              opacity: Number(b.qty) > 0 ? 1 : 0.55
                            }}
                          >
                            {Number(b.qty) <= 0 && (
                              <span className="font-sans font-bold px-1.5 rounded" title="Stok batch ini sudah habis" style={{ background: colorConfig?.dangerSoft || "#FEF2F2", color: colorConfig?.danger || "#DC2626" }}>HABIS</span>
                            )}
                            <span className="batch-no font-bold" style={{ color: colorConfig?.primary }}>{b.batchNo}</span>
                            <span className="batch-qty" style={{ color: colorConfig?.ink }}>({b.qty} {p.unit})</span>
                            <span className="batch-exp" style={{ color: colorConfig?.inkSoft }}>exp {fmtDate(b.expiryDate)}</span>
                            {b.quarantine && (
                              <span className="font-sans font-bold px-1.5 rounded" title="Menunggu persetujuan APJ/PJT, belum bisa disalurkan" style={{ background: colorConfig?.warnSoft || "#FFFBEB", color: colorConfig?.warn || "#D97706" }}>KARANTINA</span>
                            )}
                            <span style={{ color: u.color }} className="font-bold">· {u.label}</span>
                            <span 
                              className="text-[9px] px-1.5 py-0.5 rounded font-bold"
                              style={{
                                background: isOpname ? colorConfig?.warnSoft : colorConfig?.goodSoft,
                                color: isOpname ? colorConfig?.warn : colorConfig?.good
                              }}
                            >
                              {isOpname ? 'Opname' : 'Pembelian'}
                            </span>

                            {/* TOMBOL EDIT AKSI CEPAT DENGAN AUDIT TRAIL (tombol hapus batch dihilangkan,
                                kosongkan stok lewat penyesuaian qty = 0 supaya riwayat HPP tetap aman) */}
                            <button
                              onClick={() => openEditBatch(b)}
                              className="ml-1 p-0.5 hover:bg-gray-200 rounded cursor-pointer text-emerald-700"
                              title="Edit / Sesuaikan Stok Batch Ini"
                            >
                              <Edit2 size={11} />
                            </button>
                          </span>
                        );
                      })}
                    </div>
                  ) : (
                    <span className="text-xs italic" style={{ color: colorConfig?.inkSoft }}>Tidak ada batch aktif</span>
                  )}
                  {hiddenEmpty > 0 && (
                    <div className="text-[10px] mt-1" style={{ color: colorConfig?.inkSoft }}>+{hiddenEmpty} batch habis disembunyikan</div>
                  )}
                </td>
              </tr>
            );
          })}
          {filteredProducts.length === 0 && (
            <tr>
              <td colSpan={5} className="text-center py-8 text-sm" style={{ color: colorConfig?.inkSoft }}>
                Belum ada data stok yang cocok dengan pencarian Anda.
              </td>
            </tr>
          )}
        </tbody>
      </ResponsiveTable>

      {/* MODAL EDIT & PENYESUAIAN STOK BATCH (DENGAN ALASAN AUDIT) */}
      {editBatchModal && (
        <Modal
          title={`Penyesuaian Stok Batch — ${editBatchModal.batchNo || "Tanpa No. Batch"}`}
          onClose={() => setEditBatchModal(null)}
          colorConfig={colorConfig}
        >
          <div className="text-xs mb-3 space-y-1" style={{ color: colorConfig?.inkSoft }}>
            <div>Tanggal Kedaluwarsa: <span className="tabular-nums font-bold">{fmtDate(editBatchModal.expiryDate)}</span></div>
            {editBatchModal.lastAdjustedAt && (
              <div className="text-[11px] text-amber-700">
                Terakhir disesuaikan: {fmtDate(editBatchModal.lastAdjustedAt)} ({editBatchModal.lastAdjustedReason || "-"})
              </div>
            )}
          </div>

          <Field label="Jumlah Stok Fisik Baru (Qty)" colorConfig={colorConfig}>
            <TextInput
              type="number"
              value={editQty}
              onChange={(e) => setEditQty(e.target.value)}
              placeholder="0"
              colorConfig={colorConfig}
            />
          </Field>

          {!(Number(editBatchModal.costPrice) > 0) && (
            <Field label="Harga pokok per unit (Rp) — batch ini belum punya harga pokok" colorConfig={colorConfig}>
              <TextInput type="number" value={editCost} onChange={(e) => setEditCost(e.target.value)} placeholder="Isi sesuai harga beli per unit (tanpa PPN)" colorConfig={colorConfig} />
              <div className="text-[11px] mt-1" style={{ color: colorConfig?.inkSoft }}>Setelah diisi, HPP dan nilai persediaan batch ini ikut dihitung. Harga pokok yang sudah terisi tidak bisa diubah dari sini.</div>
            </Field>
          )}

          <Field label="Alasan Penyesuaian Stok (Wajib)" colorConfig={colorConfig}>
            <TextInput
              value={adjustReason}
              onChange={(e) => setAdjustReason(e.target.value)}
              placeholder="Contoh: Koreksi stok ganda / Fisik rusak / Opname fisik"
              colorConfig={colorConfig}
            />
          </Field>

          <div className="flex gap-2 mt-4">
            <Button
              onClick={handleSaveBatchQty}
              className="w-full justify-center cursor-pointer"
              colorConfig={colorConfig}
            >
              Simpan Penyesuaian
            </Button>
          </div>
        </Modal>
      )}

      {/* MODAL IMPORT STOK (ASLI MILIKMU) */}
      {modalImport && (
        <Modal title="Import Stok & Batch (Opname Awal / Pembelian)" onClose={() => setModalImport(false)} wide colorConfig={colorConfig}>
          <div className="space-y-4">
            <div className="bg-emerald-50 border border-emerald-200 p-3 rounded-lg text-xs text-emerald-900 flex justify-between items-center">
              <div>
                <strong>Petunjuk:</strong> Unduh format template CSV di bawah ini, isi data batch stok opname awal Anda, lalu upload kembali.
              </div>
              <Button onClick={downloadCSVTemplate} variant="secondary" className="!bg-white shrink-0" colorConfig={colorConfig}>
                <Download size={14} /> Template CSV
              </Button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Field label="Pilih Asal Masuk Produk" colorConfig={colorConfig}>
                <Select value={sourceType} onChange={(e) => setSourceType(e.target.value)} colorConfig={colorConfig}>
                  <option value="opname_awal">Stok Opname Awal / Adjustment Gudang</option>
                  <option value="pembelian">Hasil Pembelian / Kiriman Supplier</option>
                </Select>
              </Field>

              {sourceType === "pembelian" ? (
                <Field label="Pilih Supplier / PBF Vendor" colorConfig={colorConfig}>
                  <SearchableSelect value={selectedSupplierId} onChange={setSelectedSupplierId} colorConfig={colorConfig} placeholder="-- Tanpa Supplier Terikat --"
                    emptyOptionLabel="-- Tanpa Supplier Terikat --"
                    options={(suppliers || []).map((s) => ({ value: s.id, label: s.name, sublabel: [s.category, s.address].filter(Boolean).join(" · ") }))} />
                </Field>
              ) : (
                <Field label="Keterangan" colorConfig={colorConfig}>
                  <TextInput value="Stok Awal Sistem / Stock Opname" readOnly className="!bg-gray-100 tabular-nums text-xs" colorConfig={colorConfig} />
                </Field>
              )}
            </div>

            <Field label="Upload File CSV Data Batch Stok" colorConfig={colorConfig}>
              <input
                type="file"
                ref={fileInputRef}
                accept=".csv, .txt"
                onChange={handleFileUpload}
                className="w-full text-xs p-2 border rounded-lg bg-white"
                style={{ borderColor: colorConfig?.border }}
              />
            </Field>

            {parsedData.length > 0 && (
              <div>
                <div className="text-xs font-semibold mb-2" style={{ color: colorConfig?.primary }}>
                  Preview Data Opname yang Akan Di-import ({parsedData.length} Baris):
                </div>
                <div className="max-h-56 overflow-y-auto border rounded-lg" style={{ borderColor: colorConfig?.border }}>
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-gray-100 text-left border-b tabular-nums">
                        <th className="p-2">Status Produk</th>
                        <th className="p-2">No Batch</th>
                        <th className="p-2">Exp Date</th>
                        <th className="p-2">Qty</th>
                        <th className="p-2">Harga Beli</th>
                      </tr>
                    </thead>
                    <tbody>
                      {parsedData.map((d, idx) => (
                        <tr key={idx} className={`border-b ${!d.isValid ? 'bg-red-50' : ''}`}>
                          <td className="p-2">
                            {d.isValid ? (
                              <span className="text-emerald-700 font-semibold">{findName(products, d.productId)}</span>
                            ) : (
                              <span className="text-red-600 font-semibold">{!d.edValid ? `❌ Tanggal expiry kosong/tidak valid: "${d.rawProductName}"` : `❌ Tidak Cocok: "${d.rawProductName}"`}</span>
                            )}
                          </td>
                          <td className="p-2 tabular-nums">{d.batchNo}</td>
                          <td className="p-2 tabular-nums">{fmtDate(d.expiryDate)}</td>
                          <td className="p-2 tabular-nums font-bold">{d.qty}</td>
                          <td className="p-2 tabular-nums">{fmtIDR(d.costPrice)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t" style={{ borderColor: colorConfig?.border }}>
              <Button variant="ghost" onClick={() => setModalImport(false)} colorConfig={colorConfig}>Batal</Button>
              <Button onClick={submitImport} disabled={parsedData.length === 0} colorConfig={colorConfig}>
                Proses & Import Batch Stok
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
