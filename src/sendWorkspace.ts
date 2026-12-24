// Reuse the exact session binding and idempotency key. Do not infer a failed
// write from a transport error, a generic 409 or a lost response.
export async function sendWorkspace(
  payload: { action: string; requestId?: string },
  stillCurrent: () => boolean,
) {
  const { action, requestId } = payload;
  const body = JSON.stringify(payload);
  const signal = AbortSignal.timeout(
    action === "evaluateCase" || action === "analyze" || action === "pullFeeds"
      ? 60000
      : 30000,
  );
  for (let attempt = 0; ; attempt++) {
    const res = await fetch("/api/workspace", {
      method: "POST",
      credentials: "same-origin",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body,
      signal,
    });
    if (
      action !== "create" ||
      !requestId ||
      attempt >= 3 ||
      res.status !== 409 ||
      res.headers.get("X-Curnul-Write") !== "rejected" ||
      !stillCurrent() ||
      signal.aborted
    )
      return res;
    await new Promise((resolve) =>
      setTimeout(resolve, (25 + Math.random() * 50) * 2 ** attempt),
    );
    if (!stillCurrent() || signal.aborted) return res;
    await res.body?.cancel().catch(() => {});
  }
}
