import { appendWitness } from "./witness.js";
import { withWitness } from "./witnessFile.js";
import { record } from "./requestTiming.js";
import {
  rememberSnapshot,
  recallSnapshot,
  forgetSnapshot,
} from "./snapshotCache.js";
import { DatabaseSync } from "node:sqlite";
import { mkdtemp, readFile, writeFile, rm, mkdir } from "node:fs/promises";
import { withWorkspaceQueue } from "./queue.js";
import { readVersioned, SnapshotChanged } from "./drBlob.js";
import { channel } from "node:diagnostics_channel";
import { join, resolve } from "node:path";
import { tmpdir, homedir } from "node:os";
import {
  BlobPreconditionFailedError,
  BlobNotFoundError,
  put,
} from "@vercel/blob";

const telemetry = channel("curnul.storage");
const limit = 4 * 1024 * 1024;
const ordinaryLimit = limit - 512 * 1024;
const sessionLimit = limit - 256 * 1024;
// Only an explicit remote conditional-write rejection qualifies for a client replay.
export class RejectedWrite extends Error {
  constructor() {
    super("CONFLICT");
  }
}
type Budget = boolean | "session";
export function storageUsage(db: DatabaseSync) {
  const bytes =
    Number(db.prepare("PRAGMA page_count").get()!.page_count) *
    Number(db.prepare("PRAGMA page_size").get()!.page_size);
  return { bytes, ordinaryLimit, sessionLimit, limit };
}
type Operation<T> = (db: DatabaseSync) => Promise<T>;
// A workspace has its own SQLite file. Only publish a committed snapshot after
// the callback succeeds; if another writer won the race, discard our result.
export async function access<T>(
  code: string,
  create: boolean,
  task: Operation<T>,
  localDir?: string,
  reserveAccess: Budget | ((result: T) => Budget) = false,
  replaySafe: boolean | { serverOnlySince: number } = false,
): Promise<T> {
  if (!/^[a-f0-9]{20}$/.test(code)) throw Error("INVALID_LOGIN");
  const namespace =
    process.env.VERCEL && !localDir
      ? "remote:" + (process.env.VERCEL_ENV === "production" ? "prod" : "dev")
      : "local:" + resolve(localDir || join(homedir(), ".curnul-local"));
  // A multi-workspace operation may retry one rejected step internally.
  // Share its clock across queues and never advertise a whole-request replay.
  const start =
    typeof replaySafe === "object" ? replaySafe.serverOnlySince : performance.now();
  const deadline = start + 24000;
  return withWorkspaceQueue(
    namespace + ":" + code,
    async () => {
      // Only retry a rejected conditional write or discarded read. Reopen from scratch and run the
      // entire transaction including session and role checks against fresh state.
      const remaining = Math.floor(deadline - performance.now());
      if (remaining <= 0) throw Error("CONFLICT");
      const signal = AbortSignal.timeout(remaining);
      for (let attempt = 0; ; attempt++) {
        try {
          signal.throwIfAborted();
          return await once(
            code,
            create,
            task,
            localDir,
            reserveAccess,
            signal,
          );
        } catch (error) {
          const discardedRead = error instanceof SnapshotChanged;
          if (!discardedRead && !(error instanceof BlobPreconditionFailedError))
            throw error;
          if (
            (!discardedRead && !replaySafe) ||
            create ||
            attempt >= 3 ||
            performance.now() - start > 21000
          ) {
            if (!discardedRead && replaySafe === true && !create)
              throw new RejectedWrite();
            throw Error("CONFLICT");
          }
          if (telemetry.hasSubscribers)
            telemetry.publish({ type: "retry", attempt: attempt + 1 });
          await new Promise((resolve) =>
            setTimeout(resolve, (50 + Math.random() * 200) * 2 ** attempt),
          );
        }
      }
    },
    (depth, waitMs) => {
      record("wait", waitMs);
      if (telemetry.hasSubscribers)
        telemetry.publish({ type: "queue", depth, waitMs });
    },
    deadline,
  );
}
async function once<T>(
  code: string,
  create: boolean,
  task: Operation<T>,
  localDir: string | undefined,
  reserveAccess: Budget | ((result: T) => Budget),
  signal: AbortSignal,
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
  const cache = remote && process.env.CURNUL_SNAPSHOT_CACHE !== "off";
  if (remote && !cache) forgetSnapshot(key);
  let db: DatabaseSync | undefined,
    created = false,
    committed = false;
  try {
    let snapshot: Awaited<ReturnType<typeof readVersioned>> | undefined;
    if (remote && !create) {
      // Obtain the origin ETag before reading. If a writer intervenes, the
      // subsequent ifMatch fails, even when the download sees the new file.
      const start = performance.now();
      snapshot = await readVersioned(
        key,
        signal,
        cache ? recallSnapshot : undefined,
      );
      record("read", performance.now() - start);
      await writeFile(path, snapshot.bytes, { mode: 0o600, flag: "wx" });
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
    db.exec("PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA secure_delete=ON");
    // Another process may hold the same local file. Wait only before the
    // callback, asynchronously so a pending password hash can settle.
    const until = performance.now() + 1800;
    for (let i = 0; ; i++) {
      signal.throwIfAborted();
      try {
        db.exec("BEGIN IMMEDIATE");
        break;
      } catch (error) {
        if (
          remote ||
          create ||
          !(error instanceof Error) ||
          (error as Error & { errcode?: number }).errcode !== 5 ||
          performance.now() >= until ||
          i >= 16
        )
          throw error;
        if (telemetry.hasSubscribers)
          telemetry.publish({ type: "retry", attempt: i + 1 });
        await new Promise((resolve) =>
          setTimeout(resolve, Math.min(200, 20 * 2 ** i) + Math.random() * 15),
        );
      }
    }
    const taskStart = performance.now();
    const result = await task(db);
    record("process", performance.now() - taskStart);
    // A submission may turn into a terminal safety action. Only that result
    // is eligible to consume the reserve, never an ordinary successful write.
    const reserve =
      typeof reserveAccess === "function"
        ? reserveAccess(result)
        : reserveAccess;
    const dirty =
      create || Number(db.prepare("SELECT total_changes() AS n").get()?.n) > 0;
    const ceiling =
      reserve === "session" ? sessionLimit : reserve ? limit : ordinaryLimit;
    if (dirty && storageUsage(db).bytes > ceiling) throw Error("CAPACITY");
    signal.throwIfAborted();
    db.exec("COMMIT");
    committed = true;
    if (dirty && !remote && !process.env.VERCEL &&
        (process.env.CURNUL_WITNESS_DIR !== undefined || process.env.CURNUL_WITNESS_KEY !== undefined)){
      // A failed observation must never turn a committed change into a retry.
      const source=db;
      try {
        withWitness(code, root, (ledger,key)=>{
          source.exec("BEGIN");
          try {appendWitness(source,ledger,code,key)}
          finally{source.exec("ROLLBACK")}
        })
      } catch {
        try {console.warn("CURNUL_WITNESS_UNAVAILABLE")} catch { /* preserve the commit */ }
      }
    }
    db.close();
    db = undefined;
    if (remote && dirty) {
      const bytes = await readFile(path);
      if (bytes.length > limit) throw Error("CAPACITY");
      const start = performance.now();
      const uploaded = await put(key, bytes, {
        access: "private",
        contentType: "application/octet-stream",
        addRandomSuffix: false,
        allowOverwrite: !create,
        abortSignal: signal,
        ...(snapshot ? { ifMatch: snapshot.etag } : {}),
      });
      record("put", performance.now() - start);
      if (
        cache &&
        uploaded?.pathname === key &&
        typeof uploaded.etag === "string" &&
        uploaded.etag.trim()
      )
        rememberSnapshot(key, uploaded.etag, bytes);
      else forgetSnapshot(key);
    }
    if (snapshot && !dirty) {
      const start = performance.now();
      await snapshot.verify();
      record("verify", performance.now() - start);
    }
    return result;
  } catch (e) {
    if (remote) forgetSnapshot(key);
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
