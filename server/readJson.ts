import type { IncomingMessage } from "node:http";

export async function read(
  req: IncomingMessage & { body?: unknown },
  limit = 16384,
  allowEmpty = false,
) {
  if (Number(req.headers["content-length"]) > limit)
    throw Error("INVALID_INPUT");
  let data = req.body;
  if (data === undefined) {
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const part of req) {
      size += part.length;
      if (size > limit) throw Error("INVALID_INPUT");
      chunks.push(Buffer.from(part));
    }
    data = Buffer.concat(chunks).toString("utf8");
  }
  if (allowEmpty && data === "") return {} as Record<string, unknown>;
  if (typeof data === "string") data = JSON.parse(data);
  if (
    !data ||
    Array.isArray(data) ||
    typeof data !== "object" ||
    Buffer.byteLength(JSON.stringify(data), "utf8") > limit
  )
    throw Error("INVALID_INPUT");
  return data as Record<string, unknown>;
}
