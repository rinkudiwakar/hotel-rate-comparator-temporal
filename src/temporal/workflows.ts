import { proxyActivities, CancellationScope, sleep, isCancellation } from "@temporalio/workflow";
import type * as activities from "./activities.js";
import { selectBestRate, cheapestHotel } from "../shared/selection.js";
import type { SearchInput, SearchResult, SupplierResult } from "../shared/types.js";

// Up to 3 attempts, so a supplier that fails twice and then responds still works.
const acts = proxyActivities<typeof activities>({
  startToCloseTimeout: "10 seconds",
  retry: { maximumAttempts: 3, initialInterval: "200 milliseconds", backoffCoefficient: 2 },
});

const SUPPLIER_BUDGET_MS = 5000;

// Each supplier gets its own scope so a slow one can be cancelled
// without touching the other call.
async function callWithBudget(label: "A" | "B", fn: () => Promise<SupplierResult>) {
  const scope = new CancellationScope();
  try {
    return await Promise.race([
      scope.run(fn),
      sleep(SUPPLIER_BUDGET_MS).then(() => {
        throw new Error(`Supplier ${label} timed out after ${SUPPLIER_BUDGET_MS}ms`);
      }),
    ]);
  } finally {
    // Cancels the activity if it is still running (timeout or user cancel).
    // A no-op when the activity already finished.
    scope.cancel();
  }
}

export async function hotelSearchWorkflow(input: SearchInput): Promise<SearchResult> {
  const settled = await Promise.allSettled([
    callWithBudget("A", () => acts.fetchSupplierA(input)),
    callWithBudget("B", () => acts.fetchSupplierB(input)),
  ]);

  // If the user cancelled the search, say so. Without this check the
  // cancellation would be reported as "both suppliers failed".
  for (const s of settled) {
    if (s.status === "rejected" && isCancellation(s.reason)) throw s.reason;
  }

  const ids = ["A", "B"] as const;
  const ok: SupplierResult[] = [];
  const comparison = settled.map((s, i) => {
    if (s.status === "fulfilled") {
      ok.push(s.value);
      const c = cheapestHotel(s.value.hotels);
      return { supplier: ids[i], status: c ? ("ok" as const) : ("empty" as const), cheapest: c };
    }
    const msg = s.reason instanceof Error ? s.reason.message : String(s.reason);
    return {
      supplier: ids[i],
      status: /timed out/i.test(msg) ? ("timeout" as const) : ("failed" as const),
      cheapest: null,
      error: msg,
    };
  });

  if (!ok.length) throw new Error("Both suppliers failed. Please try again.");
  const best = selectBestRate(ok);
  if (!best) throw new Error("No hotels found");
  return { best, comparison, city: input.city, checkIn: input.checkIn, checkOut: input.checkOut };
}
