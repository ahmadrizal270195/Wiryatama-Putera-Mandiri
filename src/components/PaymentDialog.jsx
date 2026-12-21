import React, { useState } from "react";
import { useCashAccounts } from "../accounting/useCashAccounts";
import { resolveCashAccount } from "../accounting/coa";
import { Modal, Field, TextInput, Select, Button } from "./UIComponents";
import { isCleared, blockedReason } from "../qa";
import { POTONGAN_KINDS, potonganTotal, settledAmount, suggestTaxPotongan, cleanPotongan, isTaxCollector, lainBase, belowCollectionThreshold } from "../paymentDeductions";

// =====================================================================
//  FORM CATAT PEMBAYARAN (dipakai di Finance, Faktur Penjualan, Faktur Pembelian)
//  Satu sumber logika: potongan pajak instansi, potongan lain (Rp / %), validasi sisa.
//  Pakai: const { openPay, openEditPay, dialog } = usePaymentDialog({...}); lalu render {dialog}.
// =====================================================================

export const PAYMENT_METHODS = ["Transfer Bank", "Tunai", "Giro/Cek", "Lainnya"];

export function usePaymentDialog(deps) {
  const {
    invoices, pInvoices, sos, customers, paymentsIn, paymentsOut, savePaymentsIn, savePaymentsOut,
    invoiceReturnedAmount, getInvoiceSisa, getPInvoiceSisa, notify, uid, todayISO, fmtIDR, colorConfig: COLOR,
  } = deps;
  const [payModal, setPayModal] = useState(null);
  const cashAccts = useCashAccounts();
  const EMPTY_POT = { ppn: "", pph22: "", pph23: "", admin: "", lain: "" };
  const [payForm, setPayForm] = useState({ amount: "", date: todayISO(), method: PAYMENT_METHODS[0], accountId: "", note: "", pot: EMPTY_POT, lainNote: "", lainMode: "amount", lainPct: "", buktiNo: "" });
  // Faktur yang sedang dibayar di modal (buat dasar hitung potongan persen)
  const modalInvoice = (m) => (!m ? null : m.kind === "invoice" ? m.doc : m.kind === "edit-in" && m.pay?.invoiceId ? (invoices || []).find((i) => i.id === m.pay.invoiceId) : null);
  // Dasar hitung potongan lain (%): instansi = tagihan - retur - PPN - PPh, biasa = tagihan - retur
  const lainBaseOf = (f, inv) => (!inv ? 0 : lainBase(inv, {
    returned: invoiceReturnedAmount ? invoiceReturnedAmount(inv.id) : 0,
    collector: isTaxCollector(invoiceCustomer(inv)),
    ppn: f.pot?.ppn, pph22: f.pot?.pph22, pph23: f.pot?.pph23,
  }));
  const lainAmountOf = (f, inv) => (f.lainMode === "percent" ? Math.round(lainBaseOf(f, inv) * (Number(f.lainPct) || 0) / 100) : Number(f.pot?.lain) || 0);
  const potList = (f, inv) => cleanPotongan(POTONGAN_KINDS.map((k) => (k.id === "lain"
    ? { kind: "lain", amount: lainAmountOf(f, inv), note: f.lainNote, ...(f.lainMode === "percent" ? { pct: f.lainPct, base: lainBaseOf(f, inv) } : {}) }
    : { kind: k.id, amount: f.pot?.[k.id], note: "" })));
  const potFormFrom = (list) => {
    const pot = { ...EMPTY_POT }; let lainNote = ""; let lainMode = "amount"; let lainPct = "";
    (list || []).forEach((x) => {
      pot[x.kind] = String((Number(pot[x.kind]) || 0) + (Number(x.amount) || 0));
      if (x.kind === "lain") { lainNote = x.note || ""; if (Number(x.pct) > 0) { lainMode = "percent"; lainPct = String(x.pct); } }
    });
    return { pot, lainNote, lainMode, lainPct };
  };
  const invoiceCustomer = (inv) => {
    const so = !inv?.customerId ? (sos || []).find((x) => x.id === inv?.soId) : null;
    return (customers || []).find((c) => c.id === (inv?.customerId || so?.customerId));
  };

  function openPay(kind, doc) {
    let amount = 0;
    let pot = { ...EMPTY_POT };
    if (kind === "invoice") {
      amount = getInvoiceSisa(doc);
      // Pelanggan pemungut pajak: PPN & PPh 22 otomatis diusulkan, uang yang diterima = sisa - potongan
      const cust = invoiceCustomer(doc);
      const alreadyCut = (paymentsIn || []).some((p) => p.invoiceId === doc.id && potonganTotal(p) > 0);
      if (isTaxCollector(cust) && !alreadyCut) {
        const sug = suggestTaxPotongan(doc, { returned: invoiceReturnedAmount ? invoiceReturnedAmount(doc.id) : 0 });
        const cut = Math.min(amount, sug.ppn + sug.pph22);
        if (cut > 0) { pot = { ...pot, ppn: String(sug.ppn), pph22: String(sug.pph22) }; amount = Math.max(0, amount - cut); }
      }
    }
    else if (kind === "dp") amount = 0;
    else if (kind === "pInvoice") amount = getPInvoiceSisa(doc);
    setPayForm({ amount, date: todayISO(), method: PAYMENT_METHODS[0], accountId: "", note: "", pot, lainNote: "", lainMode: "amount", lainPct: "", buktiNo: "" });
    // CDOB: faktur langsung yang masih menunggu / ditolak APJ-PJT belum boleh ditagih.
    if (kind === "invoice" && doc && !isCleared(doc)) return notify(blockedReason(doc, `Faktur ${doc.noFaktur}`), "danger");
    setPayModal({ kind, doc });
  }

  function openEditPay(kind, payObj) {
    setPayForm({ amount: payObj.amount, date: payObj.date || todayISO(), method: payObj.method || PAYMENT_METHODS[0], accountId: payObj.accountId || "", note: payObj.note || "", ...potFormFrom(payObj.potongan), buktiNo: payObj.buktiNo || "" });
    setPayModal({ kind, pay: payObj });
  }

  async function submitPayment() {
    const amt = Number(payForm.amount) || 0;
    const allowPot = payModal.kind === "invoice" || (payModal.kind === "edit-in" && payModal.pay?.invoiceId);
    const pot = allowPot ? potList(payForm, modalInvoice(payModal)) : [];
    const potSum = pot.reduce((s, x) => s + x.amount, 0);
    if (amt < 0) return notify("Jumlah uang diterima nggak boleh minus", "danger");
    if (amt + potSum <= 0) return notify("Jumlah pembayaran harus lebih dari 0", "danger");
    if (pot.some((x) => x.kind === "lain") && !String(payForm.lainNote || "").trim()) return notify("Potongan lain wajib diisi keterangannya (potongan apa)", "danger");
    const settle = amt + potSum;
    const potFields = allowPot ? { potongan: pot, buktiNo: String(payForm.buktiNo || "").trim() } : {};

    // Validasi supaya pembayaran tidak bisa melebihi sisa tagihan (mencegah salah ketik/salah input)
    if (payModal.kind === "invoice") {
      const sisa = getInvoiceSisa(payModal.doc);
      if (settle > sisa + 0.5) return notify(`Uang + potongan (${fmtIDR(settle)}) melebihi sisa piutang (${fmtIDR(sisa)}). Periksa kembali nominalnya.`, "danger");
    }
    if (!allowPot && amt <= 0) return notify("Jumlah pembayaran harus lebih dari 0", "danger");
    if (payModal.kind === "pInvoice") {
      const sisa = getPInvoiceSisa(payModal.doc);
      if (amt > sisa) return notify(`Jumlah melebihi sisa hutang (${fmtIDR(sisa)}). Periksa kembali nominalnya.`, "danger");
    }
    if (payModal.kind === "edit-in" && payModal.pay.invoiceId) {
      const inv = (invoices || []).find((i) => i.id === payModal.pay.invoiceId);
      if (inv) {
        const sisaExcludingThis = getInvoiceSisa(inv) + settledAmount(payModal.pay);
        if (settle > sisaExcludingThis + 0.5) return notify(`Uang + potongan melebihi sisa piutang (${fmtIDR(sisaExcludingThis)}). Periksa kembali nominalnya.`, "danger");
      }
    }
    if (payModal.kind === "edit-out" && payModal.pay.pInvoiceId) {
      const inv = (pInvoices || []).find((i) => i.id === payModal.pay.pInvoiceId);
      if (inv) {
        const sisaExcludingThis = getPInvoiceSisa(inv) + (Number(payModal.pay.amount) || 0);
        if (amt > sisaExcludingThis) return notify(`Jumlah melebihi sisa hutang (${fmtIDR(sisaExcludingThis)}). Periksa kembali nominalnya.`, "danger");
      }
    }

    if (payModal.kind === "edit-in") {
      const updated = (paymentsIn || []).map((p) => (p.id === payModal.pay.id ? { ...p, amount: amt, date: payForm.date, method: payForm.method, accountId: payForm.accountId || "", note: payForm.note, ...potFields } : p));
      await savePaymentsIn(updated);
      notify("Pembayaran masuk diperbarui");
      setPayModal(null);
      return;
    }

    if (payModal.kind === "edit-out") {
      const updated = (paymentsOut || []).map((p) => (p.id === payModal.pay.id ? { ...p, amount: amt, date: payForm.date, method: payForm.method, accountId: payForm.accountId || "", note: payForm.note } : p));
      await savePaymentsOut(updated);
      notify("Pembayaran keluar diperbarui");
      setPayModal(null);
      return;
    }

    const entry = { id: uid(), amount: amt, date: payForm.date, method: payForm.method, accountId: payForm.accountId || "", note: payForm.note };
    if (payModal.kind === "invoice") {
      await savePaymentsIn([...(paymentsIn || []), { ...entry, ...potFields, invoiceId: payModal.doc.id, type: "Pelunasan" }]);
      notify(`Pembayaran untuk ${payModal.doc.noFaktur} dicatat`);
    } else if (payModal.kind === "dp") {
      await savePaymentsIn([...(paymentsIn || []), { ...entry, soId: payModal.doc.id, type: "DP" }]);
      notify(`DP untuk ${payModal.doc.soNumber} dicatat`);
    } else if (payModal.kind === "pInvoice") {
      await savePaymentsOut([...(paymentsOut || []), { ...entry, pInvoiceId: payModal.doc.id }]);
      notify(`Pembayaran Faktur Supplier ${payModal.doc.noFaktur} dicatat`);
    }
    setPayModal(null);
  }

  const dialog = (
    <>
      {/* MODAL INPUT PEMBAYARAN */}
      {payModal && payModal.kind !== "dp-pick" && (
        <Modal
          title={
            payModal.kind === "invoice" ? `Catat Pembayaran — ${payModal.doc.noFaktur}`
            : payModal.kind === "dp" ? `Catat DP — ${payModal.doc.soNumber}`
            : payModal.kind === "pInvoice" ? `Bayar Hutang Supplier — ${payModal.doc.noFaktur}`
            : payModal.kind === "edit-in" ? `Edit Pembayaran Masuk`
            : payModal.kind === "edit-out" ? `Edit Pembayaran Keluar`
            : `Catat Pembayaran Keluar`
          }
          onClose={() => setPayModal(null)}
          colorConfig={COLOR}
        >
          {(() => {
            const allowPot = payModal.kind === "invoice" || (payModal.kind === "edit-in" && payModal.pay?.invoiceId);
            const inv = payModal.kind === "invoice" ? payModal.doc : allowPot ? (invoices || []).find((i) => i.id === payModal.pay.invoiceId) : null;
            const cust = inv ? invoiceCustomer(inv) : null;
            const potSum = allowPot ? potList(payForm, inv).reduce((s, x) => s + x.amount, 0) : 0;
            const sisaNow = inv ? (payModal.kind === "invoice" ? getInvoiceSisa(inv) : getInvoiceSisa(inv) + settledAmount(payModal.pay)) : 0;
            // Mode persen: potongan lain dihitung ulang, uang diterima = sisa - semua potongan
            const withRecalc = (f) => {
              if (f.lainMode !== "percent" || !inv) return f;
              const total = potList(f, inv).reduce((s, x) => s + x.amount, 0);
              return { ...f, amount: String(Math.max(0, Math.round(sisaNow - total))) };
            };
            const setPot = (k, v) => setPayForm(withRecalc({ ...payForm, pot: { ...payForm.pot, [k]: v } }));
            const autoTax = () => {
              const sug = suggestTaxPotongan(inv, { returned: invoiceReturnedAmount ? invoiceReturnedAmount(inv.id) : 0 });
              const next = { ...payForm, pot: { ...payForm.pot, ppn: String(sug.ppn), pph22: String(sug.pph22) } };
              const total = potList(next, inv).reduce((s, x) => s + x.amount, 0);
              setPayForm({ ...next, amount: String(Math.max(0, Math.round(sisaNow - total))) });
            };
            const lainIsPct = payForm.lainMode === "percent";
            const lainCalc = lainAmountOf(payForm, inv);
            const collector = isTaxCollector(cust);
            return (
              <>
                <Field label={allowPot ? "Uang diterima (masuk rekening / kas)" : "Jumlah dibayar"} colorConfig={COLOR}><TextInput type="number" value={payForm.amount} onChange={(e) => setPayForm({ ...payForm, amount: e.target.value })} colorConfig={COLOR} /></Field>
                {allowPot && (
                  <div className="rounded-lg p-3 mb-3 text-xs" style={{ background: COLOR.cardSoft || COLOR.bg, border: `1px solid ${COLOR.border}` }}>
                    <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                      <div className="font-semibold" style={{ color: COLOR.ink }}>
                        Potongan dari pelanggan
                        {isTaxCollector(cust) && <span className="ml-2 font-normal" style={{ color: COLOR.warn }}>· {cust.name} pemungut pajak</span>}
                        {isTaxCollector(cust) && inv && belowCollectionThreshold(inv).ppn && (
                          <div className="font-normal mt-0.5" style={{ color: COLOR.good }}>Nilai tagihan ≤ Rp2 juta: PPN & PPh nggak dipungut, dibayar penuh.</div>
                        )}
                      </div>
                      {inv && inv.taxType !== "none" && (
                        <button onClick={autoTax} className="text-xs font-semibold underline cursor-pointer" style={{ color: COLOR.accent }}>Hitung PPN + PPh 22 otomatis</button>
                      )}
                    </div>
                    <div className="grid grid-cols-2 gap-x-3">
                      {POTONGAN_KINDS.filter((k) => k.id !== "lain").map((k) => (
                        <Field key={k.id} label={k.label} colorConfig={COLOR}>
                          <TextInput type="number" value={payForm.pot?.[k.id] ?? ""} onChange={(e) => setPot(k.id, e.target.value)} placeholder="0" colorConfig={COLOR} />
                        </Field>
                      ))}
                      <Field label="Potongan lain" colorConfig={COLOR}>
                        <div className="flex gap-1">
                          <Select value={payForm.lainMode} onChange={(e) => setPayForm(withRecalc({ ...payForm, lainMode: e.target.value, pot: { ...payForm.pot, lain: e.target.value === "amount" ? String(lainCalc || "") : payForm.pot.lain } }))} className="!w-20 shrink-0" colorConfig={COLOR}>
                            <option value="amount">Rp</option>
                            <option value="percent">%</option>
                          </Select>
                          {lainIsPct ? (
                            <TextInput type="number" value={payForm.lainPct} onChange={(e) => setPayForm(withRecalc({ ...payForm, lainPct: e.target.value }))} placeholder="mis. 2,5" colorConfig={COLOR} />
                          ) : (
                            <TextInput type="number" value={payForm.pot?.lain ?? ""} onChange={(e) => setPot("lain", e.target.value)} placeholder="0" colorConfig={COLOR} />
                          )}
                        </div>
                        {lainIsPct && inv && (
                          <p className="text-[11px] mt-1 tabular-nums" style={{ color: COLOR.inkSoft }}>
                            = {fmtIDR(lainCalc)} ({Number(payForm.lainPct) || 0}% x {fmtIDR(lainBaseOf(payForm, inv))}, {collector ? "tagihan setelah dikurangi PPN & PPh" : "nilai tagihan"})
                          </p>
                        )}
                      </Field>
                      <Field label="No. bukti potong / SSP" colorConfig={COLOR}><TextInput value={payForm.buktiNo} onChange={(e) => setPayForm({ ...payForm, buktiNo: e.target.value })} placeholder="opsional" colorConfig={COLOR} /></Field>
                    </div>
                    {lainCalc > 0 && (
                      <Field label="Keterangan potongan lain (wajib)" colorConfig={COLOR}><TextInput value={payForm.lainNote} onChange={(e) => setPayForm({ ...payForm, lainNote: e.target.value })} placeholder="mis. selisih pembulatan, biaya materai" colorConfig={COLOR} /></Field>
                    )}
                    <div className="flex flex-col gap-0.5 pt-2 tabular-nums" style={{ borderTop: `1px solid ${COLOR.border}`, color: COLOR.ink }}>
                      <div className="flex justify-between"><span style={{ color: COLOR.inkSoft }}>Uang diterima</span><span>{fmtIDR(Number(payForm.amount) || 0)}</span></div>
                      <div className="flex justify-between"><span style={{ color: COLOR.inkSoft }}>Total potongan</span><span>{fmtIDR(potSum)}</span></div>
                      <div className="flex justify-between font-semibold"><span>Melunasi tagihan</span><span>{fmtIDR((Number(payForm.amount) || 0) + potSum)}</span></div>
                      {inv && <div className="flex justify-between"><span style={{ color: COLOR.inkSoft }}>Sisa piutang setelah ini</span><span style={{ color: sisaNow - (Number(payForm.amount) || 0) - potSum > 0.5 ? COLOR.warn : COLOR.good }}>{fmtIDR(Math.max(0, sisaNow - (Number(payForm.amount) || 0) - potSum))}</span></div>}
                    </div>
                  </div>
                )}
              </>
            );
          })()}
          <Field label="Tanggal" colorConfig={COLOR}><TextInput type="date" value={payForm.date} onChange={(e) => setPayForm({ ...payForm, date: e.target.value })} colorConfig={COLOR} /></Field>
          <Field label="Metode" colorConfig={COLOR}>
            <Select value={payForm.method} onChange={(e) => setPayForm({ ...payForm, method: e.target.value })} colorConfig={COLOR}>
              {PAYMENT_METHODS.map((m) => <option key={m} value={m}>{m}</option>)}
            </Select>
          </Field>
          {(() => {
            const m = payModal;
            const isOut = m.kind === "pInvoice" || m.kind === "edit-out";
            const taxType = m.kind === "invoice" || m.kind === "dp" || m.kind === "pInvoice" ? m.doc?.taxType
              : m.kind === "edit-in" ? ((invoices || []).find((i) => i.id === m.pay?.invoiceId) || (sos || []).find((x) => x.id === m.pay?.soId))?.taxType
              : (pInvoices || []).find((i) => i.id === m.pay?.pInvoiceId)?.taxType;
            const auto = resolveCashAccount(cashAccts, { method: payForm.method, taxType });
            return (
              <Field label={isOut ? "Dibayar dari rekening" : "Masuk ke rekening"} colorConfig={COLOR}>
                <Select value={payForm.accountId || ""} onChange={(e) => setPayForm({ ...payForm, accountId: e.target.value })} colorConfig={COLOR}>
                  <option value="">Otomatis: {auto?.name}</option>
                  {cashAccts.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </Select>
              </Field>
            );
          })()}
          <Field label="Catatan (opsional)" colorConfig={COLOR}><TextInput value={payForm.note} onChange={(e) => setPayForm({ ...payForm, note: e.target.value })} colorConfig={COLOR} /></Field>
          <Button onClick={submitPayment} className="w-full justify-center mt-2 cursor-pointer" colorConfig={COLOR}>Simpan Pembayaran</Button>
        </Modal>
      )}

    </>
  );

  return { openPay, openEditPay, dialog, setPayModal, invoiceCustomer };
}
