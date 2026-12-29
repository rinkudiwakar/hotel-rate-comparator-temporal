// Vercel serverless DEMO fallback: Temporal worker cannot run on Vercel, so this
// runs the same tested orchestration/selection logic with simulated suppliers.
// The real assignment path is the local Temporal workflow (see README).
import { compareSuppliers, type Fetcher } from "../src/shared/orchestrate.js";
import { hotelsFor, sleep } from "../src/server/suppliers.js";
import type { SupplierId } from "../src/shared/types.js";
import { validateSearch } from "../src/shared/validation.js";

function fetcher(supplier: SupplierId, scenario: string): Fetcher {
  return async (input) => {
    await sleep(scenario === "b-slow" && supplier === "B" ? 6000 : 400);
    if (scenario === "both-fail" || (scenario === "a-fails" && supplier === "A"))
      throw new Error(`Supplier ${supplier} unavailable`);
    if (scenario === "both-empty" || (scenario === "a-empty" && supplier === "A"))
      return { supplier, hotels: [] };
    return { supplier, hotels: hotelsFor(supplier, input.city) };
  };
}
export default async function handler(req: any, res: any) {
  if (req.method === "DELETE") return res.status(200).json({ cancelled: true, note: "Demo mode: no workflow to cancel" });
  if (req.method !== "POST") return res.status(405).json({ error: "Method not allowed" });
  const parsed = validateSearch(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  const { city, checkIn, checkOut, scenario = "" } = parsed.value;
  // Counter is per request, so repeat searches behave the same every time.
  let flakyCalls = 0;
  const fetchA: Fetcher = scenario === "flaky-a"
    ? async (input) => { flakyCalls++; if (flakyCalls <= 2) throw new Error("Supplier A temporary failure");
        return { supplier: "A", hotels: hotelsFor("A", input.city) }; }
    : fetcher("A", scenario);
  try {
    const result = await compareSuppliers({ city, checkIn, checkOut, scenario }, fetchA, fetcher("B", scenario));
    return res.status(200).json({ workflowId: "vercel-demo", demoMode: true, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return res.status(/No hotels/.test(msg) ? 404 : 502).json({ error: msg });
  }
}
