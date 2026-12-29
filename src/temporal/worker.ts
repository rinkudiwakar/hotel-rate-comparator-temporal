import { Worker, NativeConnection } from "@temporalio/worker";
import * as activities from "./activities.js";
async function main() {
  const connection = await NativeConnection.connect({ address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233" });
  const worker = await Worker.create({
    connection, namespace: process.env.TEMPORAL_NAMESPACE ?? "default",
    taskQueue: process.env.TEMPORAL_TASK_QUEUE ?? "hotel-search",
    workflowsPath: new URL("./workflows.ts", import.meta.url).pathname, activities,
  });
  console.log("Temporal worker running on task queue: hotel-search");
  await worker.run();
}
main().catch(err=>{ console.error(err); process.exit(1); });
