// Local only. Two independent Node processes use a single in-memory, conditional store over IPC.
import { fork } from "node:child_process";
import { once } from "node:events";
import { setTimeout as wait } from "node:timers/promises";
import { runScenario } from "./processScenario.mjs";

function knob(name, value, min, max) {
  const n = Number(process.env["CURNUL_" + name] ?? value);
  if (!Number.isInteger(n) || n < min || n > max)
    throw Error("invalid " + name);
  return n;
}
const groups = knob("GROUPS", 1, 1, 10),
  writers = knob("WRITERS", 4, 2, 20),
  rounds = knob("ROUNDS", 2, 1, 10);
const delay = knob("BLOB_DELAY_MS", 2, 0, 30);
function connect(cache, request, observe) {
  const env = { CURNUL_SNAPSHOT_CACHE: cache };
  for (const k of [
    "SystemRoot",
    "TEMP",
    "TMP",
    "TMPDIR",
    "PATH",
    "HOME",
    "USERPROFILE",
  ])
    if (process.env[k]) env[k] = process.env[k];
  const child = fork(new URL("./processWorker.mjs", import.meta.url), [], {
    serialization: "advanced",
    env,
    execArgv: [],
  });
  const pending = new Map();
  let serial = 0,
    closed = false;
  const ready = new Promise((resolve, reject) =>
    pending.set(0, { resolve, reject }),
  );
  function fail() {
    closed = true;
    for (const p of pending.values()) p.reject(Error("worker unavailable"));
    pending.clear();
  }
  child.on("error", fail);
  child.on("exit", fail);
  child.on("message", async (msg) => {
    if (closed) return;
    if (msg.type === "metric") return observe(msg.event);
    if (msg.type === "blob") {
      if (delay) await wait(delay);
      if (!child.connected) return;
      const reply = await request(msg);
      if (!child.connected) return;
      child.send({ type: "reply", id: msg.id, ...reply }, (e) => {
        if (e) fail();
      });
      return;
    }
    const id = msg.type === "ready" ? 0 : msg.id;
    const p = pending.get(id);
    if (!p || !["ready", "result"].includes(msg.type)) return fail();
    pending.delete(id);
    if (msg.error) p.reject(Error(msg.error));
    else p.resolve(msg.result);
  });
  return {
    ready,
    pid: child.pid,
    call(input, cookie) {
      if (closed) return Promise.reject(Error("worker unavailable"));
      const id = ++serial;
      return new Promise((resolve, reject) => {
        pending.set(id, { resolve, reject });
        child.send({ type: "call", id, input, cookie }, (e) => {
          if (e) fail();
        });
      });
    },
    async close() {
      if (child.exitCode !== null || child.signalCode !== null) return;
      const exit = once(child, "exit");
      child.kill();
      await exit;
    },
  };
}

async function run(cache) {
  const store = new Map();
  const metrics = {
    head: 0,
    get: 0,
    put: 0,
    downloadBytes: 0,
    uploadBytes: 0,
    conflicts: 0,
    retries: 0,
    peakDepth: 0,
  };
  const waits = [];
  let measuring = false,
    start,
    wallMs,
    invalid = 0;
  const reject = () => {
    invalid++;
    return { error: "FAILED" };
  };
  let probe,
    checked = false;
  function request({ op, key, bytes, ifMatch, allowOverwrite }) {
    if (
      !/^workspaces\/v1\/dev\/[a-f0-9]{20}\.sqlite$/.test(key) ||
      !["put", "head", "get"].includes(op)
    )
      return reject();
    if (measuring) metrics[op]++;
    if (probe) probe[op]++;
    let row = store.get(key);
    if (op === "put") {
      if (
        !Buffer.isBuffer(bytes) ||
        bytes.length > 4194304 ||
        bytes.length < 512
      )
        return reject();
      if (measuring) metrics.uploadBytes += bytes.length;
      if (
        row
          ? !allowOverwrite || ifMatch === undefined
          : allowOverwrite || ifMatch !== undefined
      )
        return reject();
      if (row && ifMatch !== String(row.version)) {
        if (measuring) metrics.conflicts++;
        return { error: "CAS" };
      }
      row = { bytes, version: (row?.version ?? 0) + 1 };
      store.set(key, row);
    }
    if (!row) return { error: "MISSING" };
    const data = {
      pathname: key,
      size: row.bytes.length,
      etag: String(row.version),
    };
    if (op === "get") {
      if (measuring) metrics.downloadBytes += data.size;
      data.bytes = row.bytes;
    }
    return { data };
  }
  function observe(event) {
    if (!measuring) return;
    if (event.type === "retry") metrics.retries++;
    if (event.type === "queue") {
      waits.push(event.waitMs);
      metrics.peakDepth = Math.max(metrics.peakDepth, event.depth);
    }
  }
  // Each independent queue reaches its first PUT for a group on the same origin version.
  // Include the barrier in timings. Missing peers fail the experiment.
  const races = new Map();
  async function origin(msg, worker) {
    if (measuring && msg.op === "put") {
      const race = races.get(msg.key);
      if (!race) {
        const { promise, resolve } = Promise.withResolvers();
        const timer = setTimeout(() => resolve(false), 5000);
        races.set(msg.key, { worker, tag: msg.ifMatch, resolve });
        const paired = await promise;
        clearTimeout(timer);
        if (!paired) return reject();
      } else if (race.resolve) {
        const valid = race.worker !== worker && race.tag === msg.ifMatch;
        race.resolve(valid);
        delete race.resolve;
        if (!valid) return reject();
      }
    }
    return request(msg);
  }
  const workers = [];
  const watchdog = setTimeout(() => {
    for (const w of workers) void w.close();
  }, 600000);
  try {
    for (let i = 0; i < 2; i++)
      workers.push(connect(cache, (msg) => origin(msg, i), observe));
    await Promise.all(workers.map((w) => w.ready));
    if (workers[0].pid === workers[1].pid) throw Error("worker isolation");
    const report = await runScenario({
      groups,
      writers,
      rounds,
      async call(index, input, cookie) {
        const result = await workers[index].call(input, cookie);
        if (!checked && input.action === "register") {
          // A dedicated control outside the timed run. Only the writer can reuse this version.
          const w = result.body.workspace;
          if (!result.cookie || !w) throw Error("control setup");
          try {
            for (const target of [index, 1 - index]) {
              probe = { head: 0, get: 0, put: 0 };
              const state = await workers[target].call(
                { action: "state" },
                result.cookie,
              );
              const expected = cache === "on" && target === index ? 0 : 1;
              if (
                state.body.workspace?.actor.id !== w.actor.id ||
                state.body.workspace.code !== w.code ||
                probe.head !== 2 ||
                probe.get !== expected ||
                probe.put !== 0
              )
                throw Error("cache control failed");
            }
            checked = true;
          } finally {
            probe = undefined;
          }
        }
        return result;
      },
      begin() {
        measuring = true;
        start = performance.now();
      },
      end() {
        wallMs = Math.round(performance.now() - start);
        measuring = false;
      },
    });
    const records = groups * writers * rounds;
    if (
      !checked ||
      invalid ||
      store.size !== groups ||
      races.size !== groups ||
      metrics.conflicts < groups ||
      report.latencyMs.n !== 3 * records ||
      (cache === "off" && metrics.get < 3 * records) ||
      !report.verified ||
      report.errors ||
      report.records !== records ||
      !waits.length ||
      !wallMs ||
      metrics.put - metrics.conflicts !== records ||
      metrics.head < records * 5
    )
      throw Error("reconciliation failed");
    waits.sort((a, b) => a - b);
    console.log(
      JSON.stringify({
        cache,
        groups,
        writers,
        rounds,
        delay,
        cacheControl: checked,
        wallMs,
        ...report,
        ...metrics,
        queueP90: waits[Math.ceil(waits.length * 0.9) - 1],
      }),
    );
  } finally {
    clearTimeout(watchdog);
    await Promise.allSettled(workers.map((w) => w.close()));
  }
}
for (const cache of ["off", "on"]) await run(cache);
