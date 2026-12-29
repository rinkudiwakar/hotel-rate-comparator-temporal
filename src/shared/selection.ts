import type { BestRate, Hotel, SupplierId, SupplierResult } from "./types.js";
export function cheapestHotel(hotels: Hotel[]): Hotel | null {
  if (!hotels.length) return null;
  return [...hotels].sort((a,b)=> a.price-b.price || a.hotelId.localeCompare(b.hotelId))[0];
}
/** Deterministic: lowest price wins; exact tie always picks Supplier A. */
export function selectBestRate(results: SupplierResult[]): BestRate | null {
  const candidates = results
    .map(r => ({ supplier: r.supplier, hotel: cheapestHotel(r.hotels) }))
    .filter((c): c is {supplier: SupplierId; hotel: Hotel} => c.hotel !== null)
    .sort((a,b)=> a.hotel.price-b.hotel.price || (a.supplier==="A" ? -1 : 1));
  if (!candidates.length) return null;
  const w = candidates[0];
  return { hotelId: w.hotel.hotelId, name: w.hotel.name, price: w.hotel.price, supplier: w.supplier };
}
