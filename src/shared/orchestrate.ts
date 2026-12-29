import { selectBestRate, cheapestHotel } from "./selection.js";
import type { SearchInput, SearchResult, SupplierResult } from "./types.js";
export type Fetcher = (input: SearchInput) => Promise<SupplierResult>;
export interface OrchestrateOptions { timeoutMs?: number; maxAttempts?: number; signal?: AbortSignal; }
const sleep = (ms:number)=>new Promise(r=>setTimeout(r,ms));
async function withRetry(fn: Fetcher, input: SearchInput, maxAttempts: number, signal?: AbortSignal): Promise<SupplierResult> {
  let last: unknown;
  for (let attempt=1; attempt<=maxAttempts; attempt++) {
    if (signal?.aborted) throw new Error("Cancelled by user");
    try { return await fn(input); } catch (e) { last=e; if (attempt<maxAttempts) await sleep(10*attempt); }
  }
  throw last;
}
async function withTimeout(p: Promise<SupplierResult>, ms: number): Promise<SupplierResult> {
  let t: ReturnType<typeof setTimeout>;
  const timeout = new Promise<never>((_,rej)=>{ t=setTimeout(()=>rej(new Error(`Supplier timed out after ${ms}ms`)),ms); });
  try { return await Promise.race([p,timeout]); } finally { clearTimeout(t!); }
}
/**
 * Pure orchestration mirror of the Temporal workflow semantics, unit-tested directly.
 * The workflow implements the same rules with Temporal primitives (parallel activities,
 * CancellationScope + 5s timer, activity retry policy, workflow cancellation).
 */
export async function compareSuppliers(input: SearchInput, fetchA: Fetcher, fetchB: Fetcher, opts: OrchestrateOptions = {}): Promise<SearchResult> {
  const timeoutMs = opts.timeoutMs ?? 5000, maxAttempts = opts.maxAttempts ?? 3;
  if (opts.signal?.aborted) throw new Error("Cancelled by user");
  const settled = await Promise.allSettled([
    withTimeout(withRetry(fetchA,input,maxAttempts,opts.signal), timeoutMs),
    withTimeout(withRetry(fetchB,input,maxAttempts,opts.signal), timeoutMs),
  ]);
  if (opts.signal?.aborted) throw new Error("Cancelled by user");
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
