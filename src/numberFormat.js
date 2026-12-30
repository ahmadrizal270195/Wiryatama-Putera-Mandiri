// =====================================================================
//  FORMAT ANGKA INDONESIA UNTUK INPUT: ribuan titik, desimal koma  (1.234.567,5)
//  "raw" = bentuk untuk disimpan/dihitung: angka biasa dengan titik desimal ("1234567.5") atau "" bila kosong.
// =====================================================================

const plainNumber = (n) => {
  const s = String(n);
  if (!/e/i.test(s)) return s;
  return n.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 20 });
};

// raw / angka -> teks tampilan "1.234.567,5"
export function toDisplay(value) {
  if (value === null || value === undefined || value === "") return "";
  if (typeof value === "number" && !Number.isFinite(value)) return "";
  let s = (typeof value === "number" ? plainNumber(value) : String(value)).trim();
  if (s === "") return "";
  const neg = s.startsWith("-");
  if (neg) s = s.slice(1);
  const [int = "", dec] = s.split(".");
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + grouped + (dec !== undefined ? "," + dec : "");
}

// Teks yang diketik/ditempel -> { raw, display }
//  - angka diambil, koma = desimal (satu kali), titik = pemisah ribuan (dibuang, nanti diformat ulang)
//  - kecuali titik setelah "0"/kosong ("0.5"): itu pasti desimal, bukan ribuan
//  - minus hanya di awal dan hanya bila allowNegative
export function parseTyped(text, { decimals = true, allowNegative = false } = {}) {
  let neg = false, int = "", dec = "", hasDec = false;
  const t = String(text ?? "");
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (ch === "-" && allowNegative && int === "" && !hasDec && !neg) { neg = true; continue; }
    if (ch >= "0" && ch <= "9") { if (hasDec) dec += ch; else int += ch; continue; }
    const isDecimalChar = ch === "," || (ch === "." && /^0*$/.test(int));
    if (isDecimalChar && decimals && !hasDec) { hasDec = true; if (int === "") int = "0"; }
  }
  int = int.replace(/^0+(?=\d)/, ""); // "05" -> "5", tapi "0" tetap "0"
  const digits = int !== "" || dec !== "";
  const raw = digits ? `${neg ? "-" : ""}${int === "" ? "0" : int}${hasDec && dec !== "" ? "." + dec : ""}` : "";
  const grouped = int.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const display = (neg ? "-" : "") + grouped + (hasDec ? "," + dec : "");
  return { raw, display };
}

// Teks tempelan (paste) bisa berformat Indonesia (1.500.000,50), internasional (1,500,000.50)
// atau angka polos (1500000.5). Hasilnya bentuk "raw" dengan titik desimal.
export function normalizePasted(text, { decimals = true, allowNegative = false } = {}) {
  let t = String(text ?? "").replace(/[^\d.,-]/g, "").replace(/(?!^)-/g, "");
  const neg = allowNegative && t.startsWith("-");
  t = t.replace(/-/g, "");
  const lastDot = t.lastIndexOf("."), lastComma = t.lastIndexOf(",");
  let int = t, dec = "";
  if (lastDot >= 0 && lastComma >= 0) {                       // dua-duanya ada: yang paling akhir = desimal
    const decPos = Math.max(lastDot, lastComma);
    int = t.slice(0, decPos); dec = t.slice(decPos + 1);
  } else if (lastComma >= 0) {                                // koma saja = desimal (kebiasaan Indonesia)
    int = t.slice(0, lastComma); dec = t.slice(lastComma + 1);
  } else if (lastDot >= 0) {                                  // titik saja
    const after = t.slice(lastDot + 1);
    const single = t.indexOf(".") === lastDot;
    if (single && after.length !== 3) { int = t.slice(0, lastDot); dec = after; } // "12.5" / "1234.56" = desimal
    // "1.500" / "1.500.000" = ribuan, ikut dibuang di bawah
  }
  int = int.replace(/[.,]/g, "").replace(/^0+(?=\d)/, "");
  dec = decimals ? dec.replace(/[.,]/g, "") : "";
  if (int === "" && dec === "") return "";
  return `${neg ? "-" : ""}${int === "" ? "0" : int}${dec ? "." + dec : ""}`;
}

// Bandingkan nilai raw/angka secara numerik (kosong = kosong)
export function sameNumber(a, b) {
  const na = a === "" || a === null || a === undefined ? null : Number(a);
  const nb = b === "" || b === null || b === undefined ? null : Number(b);
  if (na === null || nb === null) return na === nb;
  if (Number.isNaN(na) || Number.isNaN(nb)) return String(a) === String(b);
  return na === nb;
}

// Jumlah karakter "bermakna" (angka, koma, minus) sebelum posisi caret, dan sebaliknya: posisi caret untuk jumlah tertentu
export const countSig = (s, upTo = s.length) => (s.slice(0, upTo).match(/[0-9,\-]/g) || []).length;
export function caretForSig(display, sig) {
  if (sig <= 0) return 0;
  let n = 0;
  for (let i = 0; i < display.length; i++) {
    if (/[0-9,\-]/.test(display[i])) { n++; if (n === sig) return i + 1; }
  }
  return display.length;
}
