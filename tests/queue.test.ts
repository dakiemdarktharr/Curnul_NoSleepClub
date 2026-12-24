import { afterEach, expect, it, vi } from 'vitest'
import { withWorkspaceQueue as run } from '../server/queue'

function gate() {
  let release!: () => void
  const wait = new Promise<void>((resolve) => {
    release = resolve
  })
  return { wait, release }
}
afterEach(() => vi.useRealTimers())

it('admits one writer at a time in FIFO order and lets another workspace proceed', async () => {
  const { wait, release } = gate()
  const order: string[] = []
  const first = run('A', async () => {
    order.push('start')
    await wait
    order.push('finish')
    return 1
  })
  const second = run('A', async () => {
    order.push('second')
    return 2
  })
  const third = run('A', async () => {
    order.push('third')
    return 3
  })
  await run('B', async () => {
    order.push('other')
  })
  expect(order).toEqual(['start', 'other'])
  release()
  expect(await Promise.all([first, second, third])).toEqual([1, 2, 3])
  expect(order).toEqual(['start', 'other', 'finish', 'second', 'third'])
})

it('propagates failures without losing a following admission or timer', async () => {
  vi.useFakeTimers()
  const failure = new Error('WRITE_FAILED')
  const first = run('error', async () => {
    throw failure
  })
  const second = run('error', () => {
    throw failure
  })
  const third = run('error', async () => 42)
  const results = await Promise.allSettled([first, second, third])
  expect(results).toEqual([
    { status: 'rejected', reason: failure },
    { status: 'rejected', reason: failure },
    { status: 'fulfilled', value: 42 },
  ])
  expect(vi.getTimerCount()).toBe(0)
  expect(await run('error', async () => 7)).toBe(7)
})

it('observes original queue depth and elapsed wait while isolating observer errors', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const observe = vi.fn()
  const first = run('depth', () => wait, observe)
  vi.advanceTimersByTime(5)
  const second = run('depth', async () => 2, observe)
  vi.advanceTimersByTime(10)
  const third = run('depth', async () => 3, observe)
  vi.advanceTimersByTime(25)
  release()
  await Promise.all([first, second, third])
  expect(observe.mock.calls).toEqual([
    [0, 0],
    [1, 35],
    [2, 25],
  ])
  expect(
    await run(
      'depth',
      async () => 1,
      () => {
        throw Error('METRICS')
      },
    ),
  ).toBe(1)
  expect(vi.getTimerCount()).toBe(0)
})

it('rejects request 33 only for the full workspace, and recovers its capacity', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const work = vi.fn(async () => {
    await wait
  })
  const accepted = Array.from({ length: 32 }, () => run('full', work))
  await expect(run('full', work)).rejects.toThrow('CONFLICT')
  expect(work).toHaveBeenCalledTimes(1)
  expect(await run('other', async () => true)).toBe(true)
  release()
  await Promise.all(accepted)
  expect(work).toHaveBeenCalledTimes(32)
  expect(vi.getTimerCount()).toBe(0)
  expect(await run('full', async () => true)).toBe(true)
})

it('enforces the process limit across active and queued operations', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const accepted = Array.from({ length: 256 }, (_, i) =>
    run('global-' + (i % 8), () => wait),
  )
  const excess = vi.fn(async () => true)
  await expect(run('extra', excess)).rejects.toThrow('CONFLICT')
  expect(excess).not.toHaveBeenCalled()
  release()
  await Promise.all(accepted)
  expect(await run('extra', excess)).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('removes timed-out waiters without interrupting an active operation or a younger waiter', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const first = run('expiry', () => wait)
  const stale = vi.fn(async () => undefined)
  const expired = expect(run('expiry', stale)).rejects.toThrow('CONFLICT')
  vi.advanceTimersByTime(1_000)
  const younger = vi.fn(async () => true)
  const last = run('expiry', younger)
  vi.advanceTimersByTime(11_000)
  await expired
  expect(younger).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(1)
  release()
  await first
  expect(await last).toBe(true)
  expect(stale).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('checks elapsed time at handoff even before a delayed timer callback runs', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const first = run('late', () => wait)
  const stale = vi.fn(async () => undefined)
  const expired = expect(run('late', stale)).rejects.toThrow('CONFLICT')
  const clock = vi.spyOn(performance, 'now').mockReturnValue(12_001)
  release()
  await first
  clock.mockRestore()
  await expired
  expect(stale).not.toHaveBeenCalled()
  expect(vi.getTimerCount()).toBe(0)
})

it('limits global execution to 12 and rotates a busy workspace behind other ready workspaces', async () => {
  vi.useFakeTimers()
  const gates = Array.from({ length: 12 }, gate)
  const started: string[] = []
  const active = gates.map((g, i) =>
    run('key' + i, async () => {
      started.push('key' + i)
      await g.wait
    }),
  )
  const prior = run('key0', async () => {
    started.push('repeat')
  })
  const newcomer = run('new', async () => {
    started.push('new')
  })
  const third = run('third', async () => {
    started.push('third')
  })
  expect(started).toHaveLength(12)
  gates[0].release()
  await Promise.all([prior, newcomer, third])
  expect(started.slice(12)).toEqual(['new', 'third', 'repeat'])
  gates.forEach((g) => g.release())
  await Promise.all(active)
  expect(vi.getTimerCount()).toBe(0)
})

it('drops a workspace waiting only on global capacity without running it late', async () => {
  vi.useFakeTimers()
  const shared = gate()
  const active = Array.from({ length: 12 }, (_, i) =>
    run('busy' + i, () => shared.wait),
  )
  const late = vi.fn(async () => true)
  const blocked = expect(run('global-wait', late)).rejects.toThrow('CONFLICT')
  vi.advanceTimersByTime(12_000)
  await blocked
  shared.release()
  await Promise.all(active)
  expect(late).not.toHaveBeenCalled()
  expect(await run('global-wait', late)).toBe(true)
  expect(vi.getTimerCount()).toBe(0)
})

it('bounds queue admission by the remaining request budget, including immediate starts', async () => {
  vi.useFakeTimers()
  const { wait, release } = gate()
  const first = run('short', () => wait)
  const work = vi.fn(async () => true)
  const deadline = performance.now() + 400
  const stale = expect(run('short', work, undefined, deadline)).rejects.toThrow(
    'CONFLICT',
  )
  vi.advanceTimersByTime(399)
  expect(vi.getTimerCount()).toBe(1)
  vi.advanceTimersByTime(1)
  try {
    expect(vi.getTimerCount()).toBe(0)
    await stale
    await expect(run('idle', work, undefined, deadline)).rejects.toThrow(
      'CONFLICT',
    )
    expect(work).not.toHaveBeenCalled()
  } finally {
    release()
    await first
    await stale
  }
  expect(await run('short', work)).toBe(true)
})
