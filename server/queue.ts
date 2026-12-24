// Per-process limits, including active work in both capacity counts. Leave
// time after queueing for storage retries. Tune against measured latency and
// memory per active workspace. Keep cross-process storage version checks.
const maxActive = 12
const maxPerWorkspace = 32
const maxTotal = 256
const maxWaitMs = 12_000

type Waiter = {
  deadline: number
  timer: ReturnType<typeof setTimeout>
  admit: () => void
  reject: (error: Error) => void
}
type Queue = { workspace: string; running: boolean; waiting: Set<Waiter> }
const queues = new Map<string, Queue>()
// Insertion order gives each runnable workspace one turn. When a writer
// finishes, its workspace rejoins at the back behind all other ready keys.
const ready = new Set<Queue>()
let total = 0
let active = 0

function discardIfIdle(queue: Queue) {
  if (!queue.running && !queue.waiting.size) {
    queues.delete(queue.workspace)
    ready.delete(queue)
  }
}

function expire(queue: Queue, entry: Waiter) {
  if (!queue.waiting.delete(entry)) return
  clearTimeout(entry.timer)
  total--
  discardIfIdle(queue)
  entry.reject(Error('CONFLICT'))
}

function pump() {
  for (const queue of ready) {
    if (active >= maxActive) break
    ready.delete(queue)
    for (const entry of queue.waiting) {
      // A busy event loop can delay timer callbacks until after a release.
      if (performance.now() >= entry.deadline) {
        expire(queue, entry)
        continue
      }
      clearTimeout(entry.timer)
      queue.waiting.delete(entry)
      queue.running = true
      active++
      entry.admit()
      break
    }
  }
}

export async function withWorkspaceQueue<T>(
  workspace: string,
  operation: () => Promise<T>,
  observe?: (depth: number, waitMs: number) => void,
  deadline = Infinity,
): Promise<T> {
  const queue = queues.get(workspace) ?? {
    workspace,
    running: false,
    waiting: new Set<Waiter>(),
  }
  const depth = Number(queue.running) + queue.waiting.size
  if (depth >= maxPerWorkspace || total >= maxTotal) throw Error('CONFLICT')
  const start = performance.now()
  const waitLimit = Math.min(maxWaitMs, deadline - start)
  if (waitLimit <= 0) throw Error('CONFLICT')
  queues.set(workspace, queue)
  total++
  if (!depth && active < maxActive) {
    queue.running = true
    active++
  } else {
    await new Promise<void>((admit, reject) => {
      const entry: Waiter = {
        admit,
        reject,
        deadline: start + waitLimit,
        timer: setTimeout(() => expire(queue, entry), waitLimit),
      }
      queue.waiting.add(entry)
      if (!queue.running) ready.add(queue)
    })
  }
  try {
    const waitMs = performance.now() - start
    if (waitMs >= waitLimit) throw Error('CONFLICT')
    // Depth counts earlier requests for this workspace at arrival, including
    // its current writer. Telemetry must never change a storage result.
    if (observe) {
      try {
        void Promise.resolve(observe(depth, waitMs)).catch(() => {})
      } catch {}
    }
    return await operation()
  } finally {
    active--
    total--
    queue.running = false
    if (queue.waiting.size) ready.add(queue)
    else discardIfIdle(queue)
    pump()
  }
}
