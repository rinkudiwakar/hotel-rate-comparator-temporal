import { describe, it, expect } from "vitest";
import { compareSuppliers, type Fetcher } from "../src/shared/orchestrate.js";
import { selectBestRate } from "../src/shared/selection.js";
const input = { city:"Goa", checkIn:"2027-01-10", checkOut:"2027-01-12" };
const ok = (supplier:"A"|"B", price:number): Fetcher => async () =>
  ({ supplier, hotels:[{hotelId:`${supplier}1`,name:`Hotel ${supplier}`,price}] });
const empty = (supplier:"A"|"B"): Fetcher => async () => ({ supplier, hotels:[] });
const fail = (msg="down"): Fetcher => async () => { throw new Error(msg); };

describe("basic scenarios", ()=>{
  it("1. Supplier A cheaper -> returns A", async ()=>{
    expect((await compareSuppliers(input, ok("A",3000), ok("B",4000))).best.supplier).toBe("A"); });
  it("2. Supplier B cheaper -> returns B", async ()=>{
    expect((await compareSuppliers(input, ok("A",4000), ok("B",3000))).best.supplier).toBe("B"); });
  it("3. Same rate -> deterministically picks Supplier A", async ()=>{
    expect((await compareSuppliers(input, ok("A",3500), ok("B",3500))).best.supplier).toBe("A");
    expect(selectBestRate([{supplier:"B",hotels:[{hotelId:"b",name:"B",price:1}]},
      {supplier:"A",hotels:[{hotelId:"a",name:"A",price:1}]}])?.supplier).toBe("A"); });
  it("4. A fails, B succeeds -> returns B", async ()=>{
    const r = await compareSuppliers(input, fail(), ok("B",3200));
    expect(r.best.supplier).toBe("B"); expect(r.comparison[0].status).toBe("failed"); });
  it("5. Both fail -> error", async ()=>{
    await expect(compareSuppliers(input, fail(), fail())).rejects.toThrow(/Both suppliers failed/); });
  it("6. One empty -> uses available result", async ()=>{
    expect((await compareSuppliers(input, empty("A"), ok("B",3200))).best.supplier).toBe("B"); });
  it("7. Both empty -> No hotels found", async ()=>{
    await expect(compareSuppliers(input, empty("A"), empty("B"))).rejects.toThrow("No hotels found"); });
});
describe("advanced scenarios", ()=>{
  it("8. One supplier >5s -> slow one timed out/cancelled, proceed with other", async ()=>{
    const slow: Fetcher = () => new Promise(r=>setTimeout(()=>r({supplier:"B",hotels:[{hotelId:"b",name:"Slow",price:1000}]}),6000));
    const r = await compareSuppliers(input, ok("A",3000), slow, { timeoutMs: 300 });
    expect(r.best.supplier).toBe("A"); expect(r.comparison[1].status).toBe("timeout");
  }, 10000);
  it("9. A fails twice before success -> still succeeds within retry policy", async ()=>{
    let calls=0; const flaky: Fetcher = async ()=>{ calls++; if(calls<=2) throw new Error("temporary");
      return { supplier:"A", hotels:[{hotelId:"a",name:"Hotel A",price:2800}] }; };
    const r = await compareSuppliers(input, flaky, ok("B",4000), { maxAttempts:3 });
    expect(r.best.supplier).toBe("A"); expect(calls).toBe(3); });
  it("10. User cancels mid-way -> stops gracefully with cancellation error", async ()=>{
    const ctrl = new AbortController();
    const slow: Fetcher = () => new Promise(r=>setTimeout(()=>r({supplier:"A",hotels:[{hotelId:"a",name:"A",price:1}]}),500));
    const p = compareSuppliers(input, slow, slow, { signal: ctrl.signal });
    ctrl.abort();
    await expect(p).rejects.toThrow(/Cancelled by user/); });
});

describe("request validation", () => {
  it("accepts a normal search and trims the city", async () => {
    const { validateSearch } = await import("../src/shared/validation.js");
    const r = validateSearch({ city: " Goa ", checkIn: "2027-01-10", checkOut: "2027-01-12" });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.value.city).toBe("Goa");
  });
  it("rejects empty city, bad dates and check-out before check-in", async () => {
    const { validateSearch } = await import("../src/shared/validation.js");
    expect(validateSearch({ city: " ", checkIn: "2027-01-10", checkOut: "2027-01-12" }).ok).toBe(false);
    expect(validateSearch({ city: "Goa", checkIn: "10-01-2027", checkOut: "2027-01-12" }).ok).toBe(false);
    expect(validateSearch({ city: "Goa", checkIn: "2027-01-12", checkOut: "2027-01-10" }).ok).toBe(false);
    expect(validateSearch({ city: "Goa", checkIn: "2027-01-10", checkOut: "2027-01-12", scenario: "nope" }).ok).toBe(false);
  });
});
