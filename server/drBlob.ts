import { get, head, put } from "@vercel/blob";

const limit = 4 * 1024 * 1024;

function workspaceKey(code: string, env: "prod" | "dev") {
  if (
    typeof code !== "string" ||
    !/^[a-f0-9]{20}$/.test(code) ||
    (env !== "prod" && env !== "dev")
  )
    throw Error("INVALID_WORKSPACE");
  return `workspaces/v1/${env}/${code}.sqlite`;
}

// Transport checks only. The operator validates integrity and workspace schema.
function checkSnapshot(bytes: Buffer) {
  if (
    !Buffer.isBuffer(bytes) ||
    bytes.length < 512 ||
    bytes.length > limit ||
    !bytes.subarray(0, 16).equals(Buffer.from("SQLite format 3\0"))
  )
    throw Error("INVALID_SNAPSHOT");
  const field = bytes.readUInt16BE(16);
  const page = field === 1 ? 65536 : field;
  if (page < 512 || (page & (page - 1)) !== 0 || bytes.length % page !== 0)
    throw Error("INVALID_SNAPSHOT");
}

async function readSnapshot(key: string) {
  const before = await head(key);
  const { size, etag } = before;
  if (
    before.pathname !== key ||
    !etag?.trim() ||
    !Number.isSafeInteger(size) ||
    size < 512 ||
    size > limit
  )
    throw Error("INVALID_METADATA");

  const response = await get(key, { access: "private", useCache: false });
  if (response?.statusCode !== 200) throw Error("MISSING_BLOB");
  const reader = response.stream.getReader();
  const bytes = Buffer.alloc(size);
  let offset = 0;
  try {
    // The SDK reports zero when Content-Length is absent.
    if (
      response.blob.pathname !== key ||
      (response.blob.size !== 0 && response.blob.size !== size)
    )
      throw Error("INVALID_METADATA");
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset) throw Error("INVALID_LENGTH");
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) throw Error("INVALID_LENGTH");
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  // Compare origin tags. The GET response uses a separate HTTP ETag.
  const after = await head(key);
  if (after.pathname !== key || after.etag !== etag || after.size !== size)
    throw Error("BLOB_CHANGED");
  checkSnapshot(bytes);
  return bytes;
}

export async function downloadWorkspace(
  code: string,
  env: "prod" | "dev",
): Promise<Buffer> {
  const key = workspaceKey(code, env);
  try {
    return await readSnapshot(key);
  } catch {
    // Avoid exposing provider errors, which may include paths and request data.
    throw Error("BLOB_READ_FAILED");
  }
}

export async function publishWorkspace(
  code: string,
  env: "prod" | "dev",
  bytes: Buffer,
): Promise<void> {
  const key = workspaceKey(code, env);
  checkSnapshot(bytes);
  const snapshot = Buffer.from(bytes);
  try {
    // Enforce creation at the write itself, even if another operator races us.
    await put(key, snapshot, {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: false,
      contentType: "application/octet-stream",
    });
  } catch {
    throw Error("BLOB_PUBLISH_FAILED");
  }
  // Never delete or replace a destination after an ambiguous write.
  const restored = await readSnapshot(key).catch(() => null);
  if (!restored?.equals(snapshot)) throw Error("BLOB_VERIFY_FAILED");
}
