import type { SearchInput, SupplierId, SupplierResult } from "../shared/types.js";
const BASE = process.env.SUPPLIER_BASE_URL ?? "http://localhost:4000";
async function fetchSupplier(supplier: SupplierId, input: SearchInput): Promise<SupplierResult> {
  const q = new URLSearchParams({ city: input.city, checkIn: input.checkIn, checkOut: input.checkOut });
  if (input.scenario) q.set("scenario", input.scenario);
  const ctrl = new AbortController();
  const timer = setTimeout(()=>ctrl.abort(), 4500);
  try {
    const res = await fetch(`${BASE}/supplier${supplier}/hotels?${q}`, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`Supplier ${supplier} returned HTTP ${res.status}`);
    const hotels = await res.json();
    if (!Array.isArray(hotels)) throw new Error(`Supplier ${supplier} returned invalid payload`);
    return { supplier, hotels };
  } finally { clearTimeout(timer); }
}
export const fetchSupplierA = (input: SearchInput) => fetchSupplier("A", input);
export const fetchSupplierB = (input: SearchInput) => fetchSupplier("B", input);
