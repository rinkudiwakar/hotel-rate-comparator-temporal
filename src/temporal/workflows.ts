import { proxyActivities, CancellationScope, sleep, isCancellation } from "@temporalio/workflow";
import type * as activities from "./activities.js";
import { selectBestRate, cheapestHotel } from "../shared/selection.js";
import type { SearchInput, SearchResult, SupplierResult } from "../shared/types.js";

// Retry policy: up to 3 attempts, so "fails twice then succeeds" still succeeds.
const acts = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 seconds",
  retry: { maximumAttempts: 3, initialInterval: "200 milliseconds", backoffCoefficient: 2 },
});
const SUPPLIER_BUDGET_MS = 5000;
async function callWithBudget(label: "A"|"B", fn: () => Promise<SupplierResult>) {
  const scope = new CancellationScope();
  try {
    return await Promise.race([
      scope.run(fn),
      sleep(SUPPLIER_BUDGET_MS).then(()=>{ scope.cancel(); throw new Error(`Supplier ${label} timed out after 5000ms`); }),
    ]);
  } catch (e) {
    if (isCancellation(e)) throw e; // user/workflow cancellation propagates, stops gracefully
    throw e;
  }
}
export async function hotelSearchWorkflow(input: SearchInput): Promise<SearchResult> {
  // Parallel fan-out: both supplier activities start together.
  const settled = await Promise.allSettled([
    callWithBudget("A", () => acts.fetchSupplierA(input)),
    callWithBudget("B", () => acts.fetchSupplierB(input)),
  ]);
  const ids = ["A","B"] as const;
  const ok: SupplierResult[] = [];
  const comparison = settled.map((s,i)=>{
    if (s.status==="fulfilled") { ok.push(s.value); const c=cheapestHotel(s.value.hotels);
      return { supplier: ids[i], status: c? "ok" as const : "empty" as const, cheapest: c }; }
    const msg = s.reason instanceof Error ? s.reason.message : String(s.reason);
    return { supplier: ids[i], status: /timed out/i.test(msg)? "timeout" as const : "failed" as const, cheapest: null, error: msg };
  });
  if (!ok.length) throw new Error("Both suppliers failed. Please try again.");
  const best = selectBestRate(ok);
  if (!best) throw new Error("No hotels found");
  return { best, comparison, city: input.city, checkIn: input.checkIn, checkOut: input.checkOut };
}
