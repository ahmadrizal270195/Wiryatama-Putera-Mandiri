import React, { forwardRef, useEffect, useLayoutEffect, useRef, useState } from "react";
import { toDisplay, parseTyped, normalizePasted, sameNumber, countSig, caretForSig } from "../numberFormat";

// Input angka berformat Indonesia: ribuan titik (1.234.567), desimal koma (12,5).
// Pengganti <input type="number">: nilai yang dikirim lewat onChange tetap string angka biasa
// (e.target.value = "1234567.5" atau ""), jadi kode pemanggil tidak perlu diubah.
//  - min >= 0  -> tanda minus tidak diterima
//  - decimals={false} -> hanya bilangan bulat
const NumberInput = forwardRef(function NumberInput(
  { value, onChange, onBlur, min, max, step, decimals = true, inputMode, ...rest }, ref
) {
  const allowNegative = !(min !== undefined && min !== null && min !== "" && Number(min) >= 0);
  const opts = { decimals, allowNegative };
  const innerRef = useRef(null);
  const pendingCaret = useRef(null);
  const [display, setDisplay] = useState(() => toDisplay(value));

  const setRefs = (node) => {
    innerRef.current = node;
    if (typeof ref === "function") ref(node);
    else if (ref) ref.current = node;
  };

  // Nilai dari luar berubah (reset form, dibatasi pemanggil, dsb): tampilan ikut. Tanpa dependency supaya
  // perubahan yang ditolak pemanggil juga dikembalikan, seperti input terkontrol biasa.
  useEffect(() => {
    if (!sameNumber(parseTyped(display, opts).raw, value)) setDisplay(toDisplay(value));
  });

  // Kursor tetap di tempat yang wajar setelah teks diformat ulang
  useLayoutEffect(() => {
    if (pendingCaret.current !== null && innerRef.current && document.activeElement === innerRef.current) {
      const pos = caretForSig(display, pendingCaret.current);
      try { innerRef.current.setSelectionRange(pos, pos); } catch (e) { /* tipe input tidak mendukung */ }
    }
    pendingCaret.current = null;
  }, [display]);

  const emit = (raw, el) => {
    if (!onChange) return;
    const target = { name: rest.name, id: rest.id, value: raw, type: "number", valueAsNumber: raw === "" ? NaN : Number(raw) };
    onChange({ target, currentTarget: el || target, persist() {}, preventDefault() {}, stopPropagation() {}, nativeEvent: undefined });
  };

  const apply = (text, caretSig, el) => {
    const { raw, display: next } = parseTyped(text, opts);
    pendingCaret.current = caretSig;
    setDisplay(next);
    emit(raw, el);
  };

  return (
    <input
      autoComplete="off"
      {...rest}
      ref={setRefs}
      type="text"
      inputMode={inputMode || (decimals ? "decimal" : "numeric")}
      value={display}
      onChange={(e) => {
        const el = e.target;
        const caret = el.selectionStart ?? el.value.length;
        // Posisi kursor dihitung dari bagian teks sebelum kursor SETELAH diformat (titik ketikan "0." jadi koma, angka 0 di depan dibuang, dsb)
        apply(el.value, countSig(parseTyped(el.value.slice(0, caret), opts).display), el);
      }}
      onPaste={(e) => {
        const clip = e.clipboardData?.getData("text");
        if (clip === undefined || clip === null) return;
        e.preventDefault();
        const el = e.target;
        const s = el.selectionStart ?? 0, en = el.selectionEnd ?? s;
        const pasted = toDisplay(normalizePasted(clip, opts));
        const text = el.value.slice(0, s) + pasted + el.value.slice(en);
        apply(text, countSig(parseTyped(el.value.slice(0, s) + pasted, opts).display), el);
      }}
      onBlur={(e) => {
        const { raw } = parseTyped(display, opts);
        setDisplay(toDisplay(raw)); // buang koma/minus yang menggantung
        if (onBlur) onBlur(e);
      }}
    />
  );
});

export default NumberInput;
