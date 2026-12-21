import { useEffect, useState } from "react";
import { loadListStrict } from "../storage";
import { withAccountingDefaults } from "./coa";

// Daftar akun Kas & Bank dari pengaturan akuntansi (bawaan: Kas, Bank Rekening PT, Bank Rekening Owner).
export function useCashAccounts() {
  const [list, setList] = useState(() => withAccountingDefaults({}).cashAccounts);
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const l = await loadListStrict("erp-accounting");
        const item = Array.isArray(l) ? l.find((x) => x && x.id === "config") : null;
        if (item && alive) setList(withAccountingDefaults(item).cashAccounts);
      } catch (_) { /* pakai bawaan */ }
    })();
    return () => { alive = false; };
  }, []);
  return list;
}
