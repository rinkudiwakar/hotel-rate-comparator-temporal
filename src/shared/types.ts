export type SupplierId = "A" | "B";
export interface Hotel { hotelId: string; name: string; price: number; }
export interface SupplierResult { supplier: SupplierId; hotels: Hotel[]; }
export interface SearchInput { city: string; checkIn: string; checkOut: string; scenario?: string; }
export interface BestRate { hotelId: string; name: string; price: number; supplier: SupplierId; }
export interface SearchResult {
  best: BestRate;
  comparison: { supplier: SupplierId; status: "ok"|"empty"|"failed"|"timeout"; cheapest: Hotel | null; error?: string }[];
  city: string; checkIn: string; checkOut: string;
}
