import { get, head, put } from "@vercel/blob";

// The SDK reads this process-wide setting on each API call. A hidden PUT
// retry after a lost success response could return 412 for our own write.
// Configure once for online storage and recovery, never per request.
process.env.VERCEL_BLOB_RETRIES = "0";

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

export class SnapshotChanged extends Error {}
// The online service verifies reads at release and writes with ifMatch.
// Offline recovery calls verify before accepting any downloaded bytes.
export async function readVersioned(
  key: string,
  signal?: AbortSignal,
  recall?: (key: string, etag: string, size: number) => Buffer | undefined,
) {
  const metadata = () =>
    signal ? head(key, { abortSignal: signal }) : head(key);
  const before = await metadata();
  const { size, etag } = before;
  if (
    before.pathname !== key ||
    !etag?.trim() ||
    !Number.isSafeInteger(size) ||
    size < 512 ||
    size > limit
  )
    throw Error("INVALID_METADATA");

  const verify = async () => {
    const after = await metadata();
    if (after.pathname !== key) throw Error("INVALID_METADATA");
    if (after.etag !== etag || after.size !== size)
      throw new SnapshotChanged("BLOB_CHANGED");
  };
  const cached = recall?.(key, etag, size);
  if (cached) {
    checkSnapshot(cached);
    return { bytes: cached, etag, verify };
  }
  const response = await get(key, {
    access: "private",
    useCache: false,
    ...(signal ? { abortSignal: signal } : {}),
  });
  if (response?.statusCode !== 200) throw Error("MISSING_BLOB");
  const reader = response.stream.getReader();
  const bytes = Buffer.alloc(size);
  let offset = 0;
  let wrongSize = false;
  try {
    // The SDK reports zero when Content-Length is absent.
    if (response.blob.pathname !== key) throw Error("INVALID_METADATA");
    wrongSize = response.blob.size !== 0 && response.blob.size !== size;
    while (!wrongSize) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value.byteLength > size - offset) {
        wrongSize = true;
        break;
      }
      bytes.set(value, offset);
      offset += value.byteLength;
    }
    if (offset !== size) wrongSize = true;
  } finally {
    await reader.cancel().catch(() => {});
    reader.releaseLock();
  }
  // Compare origin tags. The GET response uses a separate HTTP ETag.
  if (wrongSize) {
    await verify();
    throw Error("INVALID_LENGTH");
  }
  checkSnapshot(bytes);
  return { bytes, etag, verify };
}

async function readSnapshot(key: string, onVerified?: (etag: string) => void) {
  const snapshot = await readVersioned(key);
  await snapshot.verify();
  onVerified?.(snapshot.etag);
  return snapshot.bytes;
}

export async function downloadWorkspace(
  code: string,
  env: "prod" | "dev",
  onVerified?: (etag: string) => void,
): Promise<Buffer> {
  const key = workspaceKey(code, env);
  try {
    return await readSnapshot(key, onVerified);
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
