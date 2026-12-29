import type { Hotel, SupplierId } from "../shared/types.js";
// Deterministic seeded catalogue: same city always returns same hotels/prices,
// so demos and tests are reproducible. Prices in INR per night.
const CATALOG: Record<string, {A: Hotel[]; B: Hotel[]}> = {
  goa: { A:[{hotelId:"goa-a1",name:"Palm Grove Resort, Baga",price:4200},{hotelId:"goa-a2",name:"Casa Azul, Candolim",price:5100}],
         B:[{hotelId:"goa-b1",name:"Palm Grove Resort, Baga",price:3950},{hotelId:"goa-b2",name:"Sea Breeze Suites, Calangute",price:4600}] },
  delhi: { A:[{hotelId:"del-a1",name:"Connaught Grand",price:6800},{hotelId:"del-a2",name:"Aerocity Business Hotel",price:5900}],
           B:[{hotelId:"del-b1",name:"Connaught Grand",price:7100},{hotelId:"del-b2",name:"Karol Bagh Residency",price:5400}] },
  mumbai: { A:[{hotelId:"mum-a1",name:"Marine Drive Suites",price:9200},{hotelId:"mum-a2",name:"Bandra Bay Hotel",price:8400}],
            B:[{hotelId:"mum-b1",name:"Marine Drive Suites",price:8900},{hotelId:"mum-b2",name:"Powai Lake Hotel",price:7800}] },
  jaipur: { A:[{hotelId:"jai-a1",name:"Pink City Palace Hotel",price:4600}], B:[{hotelId:"jai-b1",name:"Pink City Palace Hotel",price:4600}] },
};
export function hotelsFor(supplier: SupplierId, city: string): Hotel[] {
  const key = city.trim().toLowerCase();
  if (CATALOG[key]) return CATALOG[key][supplier];
  const base = 3000 + (key.split("").reduce((s,c)=>s+c.charCodeAt(0),0) % 40) * 100;
  const nice = city.trim().replace(/\b\w/g, c=>c.toUpperCase());
  return supplier==="A"
    ? [{hotelId:`${key}-a1`,name:`${nice} Grand Hotel`,price:base},{hotelId:`${key}-a2`,name:`${nice} City Suites`,price:base+900}]
    : [{hotelId:`${key}-b1`,name:`${nice} Grand Hotel`,price:base-250},{hotelId:`${key}-b2`,name:`${nice} Heritage Stay`,price:base+600}];
}
// Flaky simulation counters, keyed by supplier+city+scenario.
const flaky = new Map<string, number>();
export function shouldFlakyFail(supplier: SupplierId, city: string, failTimes: number): boolean {
  const k = `${supplier}:${city.toLowerCase()}`;
  const n = (flaky.get(k) ?? 0) + 1;
  // Reset after the successful attempt so the demo can be run again.
  flaky.set(k, n > failTimes ? 0 : n);
  return n <= failTimes;
}
export const sleep = (ms:number)=>new Promise(r=>setTimeout(r,ms));
