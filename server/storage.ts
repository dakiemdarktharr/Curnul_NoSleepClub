import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir, homedir } from "node:os";
import {
  BlobPreconditionFailedError,
  BlobNotFoundError,
  get,
  head,
  put,
} from "@vercel/blob";

const limit = 4 * 1024 * 1024;
type Operation<T> = (db: DatabaseSync) => Promise<T>;
// A workspace has its own SQLite file. Only publish a committed snapshot after
// the callback succeeds; if another writer won the race, discard our result.
export async function access<T>(
  code: string,
  create: boolean,
  task: Operation<T>,
  localDir?: string,
  reserveAccess = false,
  replaySafe = false,
): Promise<T> {
  // Only retry a rejected conditional write. Reopen from scratch and run the
  // entire transaction including session and role checks against fresh state.
  const began = Date.now();
  for (let attempt = 0; ; attempt++) {
    try {
      return await once(code, create, task, localDir, reserveAccess);
    } catch (error) {
      if (!(error instanceof BlobPreconditionFailedError)) throw error;
      if (!replaySafe || create || attempt >= 3 || Date.now() - began > 15000)
        throw Error("CONFLICT");
      await new Promise((resolve) =>
        setTimeout(resolve, (50 + Math.random() * 200) * 2 ** attempt),
      );
    }
  }
}
async function once<T>(
  code: string,
  create: boolean,
  task: Operation<T>,
  localDir: string | undefined,
  reserveAccess: boolean,
): Promise<T> {
  if (!/^[a-f0-9]{20}$/.test(code)) throw Error("INVALID_LOGIN");
  const remote = !!process.env.VERCEL && !localDir;
  if (remote && !process.env.BLOB_READ_WRITE_TOKEN) throw Error("UNAVAILABLE");
  const root = remote
    ? await mkdtemp(join(tmpdir(), "curnul-"))
    : localDir || join(homedir(), ".curnul-local");
  const name = code + ".sqlite";
  const key =
    "workspaces/v1/" +
    (process.env.VERCEL_ENV === "production" ? "prod/" : "dev/") +
    name;
  const path = join(root, name);
  let db: DatabaseSync | undefined,
    created = false,
    committed = false;
  try {
    let etag: string | undefined;
    if (remote && !create) {
      // Obtain the origin ETag before reading. If a writer intervenes, the
      // subsequent ifMatch fails, even when the download sees the new file.
      const metadata = await head(key);
      etag = metadata.etag;
      const response = await get(key, { access: "private", useCache: false });
      if (!response || response.statusCode !== 200)
        throw Error("INVALID_LOGIN");

      if (!etag || response.blob.size > limit) throw Error("UNAVAILABLE");
      await writeFile(
        path,
        Buffer.from(await new Response(response.stream).arrayBuffer()),
        { mode: 0o600, flag: "wx" },
      );
    }
    if (create) {
      await mkdir(root, { recursive: true, mode: 0o700 });
      await writeFile(path, "", { mode: 0o600, flag: "wx" });
      created = true;
    } else if (!remote) {
      const { stat } = await import("node:fs/promises");
      const info = await stat(path).catch(() => null);
      if (!info) throw Error("INVALID_LOGIN");
    }
    db = new DatabaseSync(path);
    db.exec(
      "PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; BEGIN IMMEDIATE",
    );
    const result = await task(db);
    const dirty =
      create || Number(db.prepare("SELECT total_changes() AS n").get()?.n) > 0;
    if (
      dirty &&
      Number(db.prepare("PRAGMA page_count").get()?.page_count) *
        Number(db.prepare("PRAGMA page_size").get()?.page_size) >
        (reserveAccess ? limit : limit - 512 * 1024)
    )
      throw Error("CAPACITY");
    db.exec("COMMIT");
    db.close();
    db = undefined;
    committed = true;
    if (remote && dirty) {
      const bytes = await readFile(path);
      if (bytes.length > limit) throw Error("CAPACITY");
      await put(key, bytes, {
        access: "private",
        contentType: "application/octet-stream",
        addRandomSuffix: false,
        allowOverwrite: !create,
        ...(etag ? { ifMatch: etag } : {}),
      });
    }
    return result;
  } catch (e) {
    if (e instanceof BlobNotFoundError) throw Error("INVALID_LOGIN");
    if (e instanceof Error && /database is locked/.test(e.message))
      throw Error("CONFLICT");
    throw e;
  } finally {
    db?.close();
    if (remote) await rm(root, { recursive: true, force: true });
    else if (created && !committed) await rm(path, { force: true });
  }
}
