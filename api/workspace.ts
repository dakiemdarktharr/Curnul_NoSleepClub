import type { IncomingMessage, ServerResponse } from "node:http";
import { RejectedWrite } from "../server/storage.js";
import { timedRequest } from "../server/requestTiming.js";
import { execute, lifetime } from "../server/service.js";
const status: Record<string, number> = {
  INVALID_INPUT: 400,
  SENSITIVE_CONTENT: 422,
  DEPENDENCY_BLOCKED: 409,
  INVALID_STATE: 409,
  APPEAL_SOURCE: 409,
  INVALID_LOGIN: 401,
  INVALID_RECOVERY: 401,
  INVALID_INVITE: 403,
  NAME_TAKEN: 409,
  FORBIDDEN: 403,
  PILOT_LOCKED: 403,
  UNAUTHORIZED: 401,
  CONFLICT: 409,
  NOT_FOUND: 404,
  SELF_REVIEW: 403,
  STALE_VERSION: 409,
  RATE_LIMITED: 429,
  CAPACITY: 409,
  NOT_CONFIGURED: 503,
  PROVIDER_ERROR: 502,
  FEED_UNAVAILABLE: 503,
  UNAVAILABLE: 503,
};
const buckets = new Map<string, { time: number; hits: number }>();
function checkBurst(req: IncomingMessage, action: unknown) {
  if (
    ![
      "login",
      "register",
      "join",
      "changePassword",
      "issueRecovery",
      "recover",
      "beginTotp",
      "confirmTotp",
      "disableTotp",
    ].includes(String(action))
  )
    return;
  const key = String(
    process.env.VERCEL
      ? req.headers["x-vercel-forwarded-for"] || "unknown"
      : req.socket.remoteAddress,
  );
  const now = Date.now();
  for (const [k, b] of buckets) if (now > b.time) buckets.delete(k);
  if (buckets.size >= 5000) throw Error("RATE_LIMITED");
  const entry = buckets.get(key) ?? { time: now + 60000, hits: 0 };
  if (++entry.hits > 15) throw Error("RATE_LIMITED");
  buckets.set(key, entry);
}
async function read(req: IncomingMessage & { body?: unknown }) {
  if (Number(req.headers["content-length"]) > 16384)
    throw Error("INVALID_INPUT");
  let data = req.body;
  if (data === undefined) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > 16384) throw Error("INVALID_INPUT");
      chunks.push(Buffer.from(part));
    }
    data = Buffer.concat(chunks).toString("utf8");
  }
  if (typeof data === "string") data = JSON.parse(data);
  if (
    !data ||
    Array.isArray(data) ||
    typeof data !== "object" ||
    Buffer.byteLength(JSON.stringify(data), "utf8") > 16384
  )
    throw Error("INVALID_INPUT");
  return data as Record<string, unknown>;
}
export default async function handler(
  req: IncomingMessage,
  res: ServerResponse,
) {
  res.setHeader("Cache-Control", "private, no-store");
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  const send = (code: number, payload: unknown) => {
    res.statusCode = code;
    res.end(JSON.stringify(payload));
  };
  if (req.method !== "POST") {
    res.setHeader("Allow", "POST");
    return send(405, { ok: false, error: "METHOD" });
  }
  const secure =
    !!process.env.VERCEL || !!(req.socket as { encrypted?: boolean }).encrypted;
  const origin = (secure ? "https://" : "http://") + req.headers.host;
  if (
    req.headers.origin !== origin ||
    !/^application\/json(?:;|$)/i.test(req.headers["content-type"] ?? "")
  )
    return send(403, { ok: false, error: "FORBIDDEN" });
  const key = secure ? "__Host-curnul" : "curnul-local";
  const cookie = req.headers.cookie
    ?.split(/;\s*/)
    .find((s) => s.startsWith(key + "="))
    ?.slice(key.length + 1);
  let retryableCreate = false;
  try {
    const input = await read(req);
    retryableCreate =
      input.action === "create" &&
      typeof input.requestId === "string" &&
      !!input.requestId;
    checkBurst(req, input.action);
    const { result, timing } = await timedRequest(() => execute(input, cookie));
    if (result.body.ok && result.body.workspace?.actor.role === "owner")
      res.setHeader("Server-Timing", timing);
    // A delayed state read for a revoked session can arrive after another tab
    // signs back in. Reads must never overwrite the browser's newer cookie.
    if (input.action !== "state" && result.cookie !== undefined)
      res.setHeader(
        "Set-Cookie",
        key +
          "=" +
          result.cookie +
          "; HttpOnly; SameSite=Strict; Path=/; Max-Age=" +
          (result.cookie ? lifetime : 0) +
          (secure ? "; Secure" : ""),
      );
    // Keep the server clock separate from the immutable workspace snapshot.
    if (result.body.ok && result.body.workspace)
      res.setHeader("X-Curnul-Snapshot-At", String(Date.now()));
    send(result.body.ok ? 200 : status[result.body.error] || 400, result.body);
  } catch (e) {
    if (retryableCreate && e instanceof RejectedWrite)
      res.setHeader("X-Curnul-Write", "rejected");
    const message = e instanceof Error ? e.message : "";
    const error =
      e instanceof SyntaxError
        ? "INVALID_INPUT"
        : Object.hasOwn(status, message)
          ? message
          : "UNAVAILABLE";
    send(status[error], { ok: false, error });
  }
}
