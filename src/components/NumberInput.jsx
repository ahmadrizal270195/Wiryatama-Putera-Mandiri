import React, { useLayoutEffect, useRef } from "react";

// Input angka dengan pemisah ribuan titik saat diketik (42310675 tampil 42.310.675).
// Koma = desimal. Ke luar (onChange) tetap dikirim angka polos dengan titik desimal ("42310675", "2.5"),
// jadi kode yang memakai e.target.value tidak perlu diubah.
export function formatNumberText(raw) {
  const s = String(raw ?? "");
  if (s === "") return "";
  const neg = s.startsWith("-");
  const body = neg ? s.slice(1) : s;
  const [i, d] = body.split(".");
  const grouped = (i || "").replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + grouped + (d !== undefined ? "," + d : "");
}

// teks tampilan/ketikan -> angka polos; null kalau tidak valid
export function parseNumberText(text) {
  let t = String(text ?? "").replace(/\s/g, "");
  if (t === "") return "";
  t = t.replace(/\./g, "").replace(",", ".");
  return /^-?\d*\.?\d*$/.test(t) ? t : null;
}

export default function NumberInput({ value, onChange, onWheel, className = "", style, type, ...rest }) {
  const ref = useRef(null);
  const caret = useRef(null);
  const raw = value === 0 || value === "0" ? "0" : value === undefined || value === null ? "" : String(value);
  const shown = formatNumberText(raw);

  // kembalikan posisi kursor setelah pemformatan (hitung dari jumlah angka di kiri kursor)
  useLayoutEffect(() => {
    if (caret.current === null || !ref.current) return;
    const el = ref.current; let digits = caret.current, pos = 0;
    for (; pos < shown.length && digits > 0; pos++) if (/[\d,-]/.test(shown[pos])) digits--;
    try { el.setSelectionRange(pos, pos); } catch (_) { /* abaikan */ }
    caret.current = null;
  });

  return (
    <input
      {...rest}
      ref={ref}
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={shown}
      onChange={(e) => {
        const el = e.target;
        const next = parseNumberText(el.value);
        if (next === null) return; // huruf / karakter lain diabaikan
        const before = el.value.slice(0, el.selectionStart ?? el.value.length);
        caret.current = (before.match(/[\d,-]/g) || []).length;
        if (onChange) onChange({ ...e, target: { ...el, value: next, name: el.name, id: el.id }, currentTarget: el });
      }}
      onWheel={(e) => { e.target.blur(); if (onWheel) onWheel(e); }}
      className={className}
      style={style}
    />
  );
}
