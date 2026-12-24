import { DatabaseSync } from "node:sqlite";
import { beforeEach, expect, it, vi } from "vitest";
import {
  readVersioned,
  SnapshotChanged,
  downloadWorkspace,
  publishWorkspace,
} from "../server/drBlob";

const blob = vi.hoisted(() => ({ head: vi.fn(), get: vi.fn(), put: vi.fn() }));
vi.mock("@vercel/blob", () => blob);

const code = "0123456789abcdef1234";
const pathname = `workspaces/v1/dev/${code}.sqlite`;
const limit = 4 * 1024 * 1024;
function sample(version: number) {
  const db = new DatabaseSync(":memory:");
  try {
    db.exec(
      `CREATE TABLE demo(id INTEGER PRIMARY KEY); PRAGMA user_version=${version}`,
    );
    return Buffer.from(db.serialize());
  } finally {
    db.close();
  }
}
const bytes = sample(1);
const metadata = { pathname, size: bytes.length, etag: "origin" };

function response(data = bytes, key = pathname) {
  return {
    statusCode: 200,
    blob: { pathname: key, size: data.length, etag: "http-tag" },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(data.subarray(0, 75));
        controller.enqueue(data.subarray(75));
        controller.close();
      },
    }),
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  blob.head.mockResolvedValue(metadata);
  blob.get.mockImplementation(async () => response());
});

it("reads private bytes without caching and brackets the download with origin checks", async () => {
  const prod = `workspaces/v1/prod/${code}.sqlite`;
  blob.head.mockResolvedValue({ ...metadata, pathname: prod });
  blob.get.mockResolvedValue(response(bytes, prod));
  const actual = await downloadWorkspace(code, "prod");
  expect(actual.equals(bytes)).toBe(true);
  expect(blob.head.mock.calls).toEqual([[prod], [prod]]);
  expect(blob.get).toHaveBeenCalledWith(prod, {
    access: "private",
    useCache: false,
  });
  const [before, after] = blob.head.mock.invocationCallOrder;
  const [read] = blob.get.mock.invocationCallOrder;
  expect(before).toBeLessThan(read);
  expect(read).toBeLessThan(after);
  expect(blob.put).not.toHaveBeenCalled();
});

it("rejects invalid paths and snapshots before using the SDK", async () => {
  await expect(downloadWorkspace("../" + code, "dev")).rejects.toThrow(
    "INVALID_WORKSPACE",
  );
  await expect(
    publishWorkspace(code, "stage" as "prod", bytes),
  ).rejects.toThrow("INVALID_WORKSPACE");
  for (const invalid of [
    Buffer.alloc(limit + 1),
    Buffer.alloc(4096),
    bytes.subarray(1),
    bytes.subarray(0, -1),
  ]) {
    await expect(publishWorkspace(code, "dev", invalid)).rejects.toThrow(
      "INVALID_SNAPSHOT",
    );
  }
  expect(blob.head).not.toHaveBeenCalled();
  expect(blob.get).not.toHaveBeenCalled();
  expect(blob.put).not.toHaveBeenCalled();
});

it.each([
  { etag: "" },
  { size: 0 },
  { size: limit + 1 },
  { pathname: "wrong" },
])("rejects invalid metadata %j before download", async (fields) => {
  blob.head.mockResolvedValue({ ...metadata, ...fields });
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
  expect(blob.get).not.toHaveBeenCalled();
});

it("rejects a missing object, stale response, or changed origin version", async () => {
  blob.head.mockRejectedValueOnce(Error("private provider detail"));
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    /^BLOB_READ_FAILED$/,
  );
  blob.get
    .mockResolvedValueOnce(null)
    .mockResolvedValueOnce({ statusCode: 304 });
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
  blob.head
    .mockResolvedValueOnce(metadata)
    .mockResolvedValueOnce({ ...metadata, etag: "changed" });
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
});

it("rejects truncated or non-SQLite data, even with matching response metadata", async () => {
  for (const invalid of [bytes.subarray(0, -1), Buffer.alloc(bytes.length)]) {
    const result = response(invalid);
    result.blob.size = bytes.length;
    blob.get.mockResolvedValueOnce(result);
    await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
      "BLOB_READ_FAILED",
    );
  }
});

it("stops the stream on overrun without waiting for end of input", async () => {
  const cancel = vi.fn();
  blob.get.mockResolvedValue({
    statusCode: 200,
    blob: { pathname, size: 0 },
    stream: new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(bytes);
        controller.enqueue(Buffer.alloc(1));
      },
      cancel,
    }),
  });
  await expect(downloadWorkspace(code, "dev")).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
  expect(cancel).toHaveBeenCalledOnce();
});

it("creates at the exact private path with overwrite disabled and reads back", async () => {
  const input = Buffer.from(bytes);
  const result = publishWorkspace(code, "dev", input);
  input.fill(0);
  await result;
  expect(blob.put).toHaveBeenCalledOnce();
  const [key, body, options] = blob.put.mock.calls[0];
  expect(key).toBe(pathname);
  expect(body.equals(bytes)).toBe(true);
  expect(options).toEqual({
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: false,
    contentType: "application/octet-stream",
  });
  expect(blob.head).toHaveBeenCalledTimes(2);
  expect(blob.get).toHaveBeenCalledWith(pathname, {
    access: "private",
    useCache: false,
  });
});

it("does not retry a rejected create or disclose the provider error", async () => {
  blob.put.mockRejectedValue(Error("already exists at a private path"));
  await expect(publishWorkspace(code, "dev", bytes)).rejects.toThrow(
    /^BLOB_PUBLISH_FAILED$/,
  );
  expect(blob.put).toHaveBeenCalledOnce();
  expect(blob.get).not.toHaveBeenCalled();
});

it("reports failed verification on different same-size bytes or a missing readback", async () => {
  const other = sample(2);
  expect(other.length).toBe(bytes.length);
  blob.get.mockResolvedValueOnce(response(other)).mockResolvedValueOnce(null);
  await expect(publishWorkspace(code, "dev", bytes)).rejects.toThrow(
    "BLOB_VERIFY_FAILED",
  );
  await expect(publishWorkspace(code, "dev", bytes)).rejects.toThrow(
    "BLOB_VERIFY_FAILED",
  );
  expect(blob.put).toHaveBeenCalledTimes(2);
});

it("only classifies a size mismatch as a retry when the origin changed", async () => {
  blob.get.mockImplementation(async () =>
    response(Buffer.concat([bytes, bytes])),
  );
  await expect(readVersioned(pathname)).rejects.toThrow("INVALID_LENGTH");
  blob.head.mockResolvedValueOnce(metadata).mockResolvedValueOnce({
    ...metadata,
    size: 2 * bytes.length,
    etag: "newer",
  });
  await expect(readVersioned(pathname)).rejects.toBeInstanceOf(SnapshotChanged);
});

it("reports only an origin tag verified after the final bytes", async () => {
  const saved = vi.fn();
  blob.get.mockResolvedValueOnce(response());
  await downloadWorkspace(code, "dev", saved);
  expect(saved).toHaveBeenCalledWith("origin");
  blob.get.mockResolvedValueOnce(response());
  blob.head
    .mockResolvedValueOnce(metadata)
    .mockResolvedValueOnce({ ...metadata, etag: "other" });
  await expect(downloadWorkspace(code, "dev", saved)).rejects.toThrow(
    "BLOB_READ_FAILED",
  );
  expect(saved).toHaveBeenCalledOnce();
});
