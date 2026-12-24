import { AsyncLocalStorage } from "node:async_hooks";

type Stage = "wait" | "read" | "process" | "put" | "verify" | "total";
const scope = new AsyncLocalStorage<Map<Stage, number>>();
export function record(stage: Stage, ms: number) {
  const data = scope.getStore();
  if (data) data.set(stage, (data.get(stage) ?? 0) + ms);
}
export async function timedRequest<T>(run: () => Promise<T>) {
  const data = new Map<Stage, number>();
  const start = performance.now();
  const result = await scope.run(data, run);
  data.set("total", performance.now() - start);
  return {
    result,
    timing: Array.from(
      data,
      ([name, duration]) => name + ";dur=" + Math.round(duration),
    ).join(", "),
  };
}
