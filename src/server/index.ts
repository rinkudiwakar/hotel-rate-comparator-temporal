import express from "express";
import cors from "cors";
import { Client, Connection } from "@temporalio/client";
import { hotelsFor, shouldFlakyFail, sleep } from "./suppliers.js";
import type { SupplierId } from "../shared/types.js";
import { validateSearch } from "../shared/validation.js";
const app = express();
app.use(cors()); app.use(express.json());
const PORT = Number(process.env.PORT ?? 4000);

// ---- Mock suppliers -------------------------------------------------------
// Scenario simulation (query param, for demo/tests):
//   ?scenario=empty | error | slow (6s) | flaky-a (A fails twice, then succeeds)
//   ?scenario=a-fails | b-slow | both-fail | both-empty | tie (use city Jaipur)
//   &delayMs=800  &failTimes=2   explicit overrides also supported.
function supplierHandler(supplier: SupplierId) {
  return async (req: express.Request, res: express.Response) => {
    const city = String(req.query.city ?? "Goa");
    const scenario = String(req.query.scenario ?? "");
    const delayMs = Number(req.query.delayMs ?? (scenario==="slow"|| (scenario==="b-slow"&&supplier==="B") ? 6000 : 300 + Math.random()*500));
    await sleep(delayMs);
    if (scenario==="error" || scenario==="both-fail" || (scenario==="a-fails"&&supplier==="A"))
      return res.status(502).json({ error: `Supplier ${supplier} unavailable` });
    if (scenario==="flaky-a" && supplier==="A" && shouldFlakyFail(supplier, city, Number(req.query.failTimes ?? 2)))
      return res.status(502).json({ error: "Supplier A temporary failure" });
    if (scenario==="empty" || scenario==="both-empty" || (scenario==="a-empty"&&supplier==="A"))
      return res.json([]);
    return res.json(hotelsFor(supplier, city));
  };
}
app.get("/supplierA/hotels", supplierHandler("A"));
app.get("/supplierB/hotels", supplierHandler("B"));
app.get("/health", (_req,res)=>res.json({ ok:true }));

// ---- Search API (Temporal client) ----------------------------------------
let client: Client | null = null;
async function temporalClient(): Promise<Client> {
  if (!client) client = new Client({ connection: await Connection.connect({ address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233" }),
    namespace: process.env.TEMPORAL_NAMESPACE ?? "default" });
  return client;
}
app.post("/api/search-hotels", async (req,res)=>{
  const parsed = validateSearch(req.body);
  if (!parsed.ok) return res.status(400).json({ error: parsed.error });
  const { city, checkIn, checkOut, scenario, requestId } = parsed.value;
  const workflowId = `hotel-search-${requestId ?? Date.now()}`;
  try {
    const c = await temporalClient();
    const handle = await c.workflow.start("hotelSearchWorkflow", {
      taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? "hotel-search", workflowId,
      args: [{ city, checkIn, checkOut, scenario }],
    });
    const result = await handle.result();
    return res.json({ workflowId, ...result });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/No hotels found/i.test(msg)) return res.status(404).json({ workflowId, error:"No hotels found" });
    if (/cancel/i.test(msg)) return res.status(499).json({ workflowId, error:"Search cancelled" });
    if (/ECONNREFUSED|Failed to connect|unavailable/i.test(msg))
      return res.status(503).json({ workflowId, error:"Temporal server is not reachable. Start it with: temporal server start-dev" });
    return res.status(502).json({ workflowId, error:"Both suppliers failed. Please try again." });
  }
});
app.delete("/api/search-hotels/:workflowId", async (req,res)=>{
  try { const c = await temporalClient();
    await c.workflow.getHandle(req.params.workflowId).cancel();
    return res.json({ cancelled:true, workflowId:req.params.workflowId });
  } catch (e) { return res.status(404).json({ error:"Workflow not found or already finished" }); }
});
app.listen(PORT, ()=>console.log(`API + mock suppliers on http://localhost:${PORT}`));
