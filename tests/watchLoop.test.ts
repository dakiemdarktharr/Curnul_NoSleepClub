import { expect, it, vi } from 'vitest'

async function harness() {
  const path = '../scripts/watch-loop.mjs'
  const { watchLoop } = await import(path)
  let time = 1000,
    version = 'v1'
  const controller = new AbortController()
  const source = { version: vi.fn(async () => version), close: vi.fn() }
  const report = vi.fn()
  const capture = vi.fn(async () => ({
    verified: true,
    archive: 'copy-' + time,
    startedAt: time,
  }))
  const wait = vi.fn(async (ms: number) => {
    time += ms
  })
  const intact = vi.fn(async () => true)
  return {
    source,
    capture,
    report,
    wait,
    intact,
    controller,
    commit: () => {
      version = 'v2'
    },
    run: (cycles = 4) =>
      watchLoop({
        source,
        capture,
        report,
        wait,
        intact,
        signal: controller.signal,
        cycles,
        intervalMs: 1000,
        maxAgeMs: 6000,
        now: () => time,
      }),
  }
}
it('captures the first version and refreshes a quiet source at half the age limit', async () => {
  const h = await harness()
  await h.run()
  expect(h.capture).toHaveBeenCalledTimes(2)
  expect(h.report.mock.calls.map((c) => c[0].startedAt)).toEqual([1000, 4000])
  expect(h.source.close).toHaveBeenCalledOnce()
})
it('does not skip commits arriving during a copy, and replaces missing archives', async () => {
  const h = await harness()
  h.capture.mockImplementationOnce(async () => {
    h.commit()
    return { verified: true, archive: 'first', startedAt: 1000 }
  })
  h.intact.mockResolvedValueOnce(false)
  await h.run()
  expect(h.report.mock.calls.map((c) => c[0].startedAt)).toEqual([
    1000, 2000, 3000,
  ])
  expect(h.intact.mock.calls).toEqual([
    ['copy-2000'],
    ['copy-3000'],
    ['copy-3000'],
  ])
})
it('stops between polls without publishing a new generation', async () => {
  const h = await harness()
  h.wait.mockImplementationOnce(async () => {
    h.controller.abort()
  })
  await h.run()
  expect(h.report).toHaveBeenCalledOnce()
  expect(h.source.version).toHaveBeenCalledOnce()
  expect(h.source.close).toHaveBeenCalledOnce()
})
it.each(['source', 'unverified', 'clock', 'write'])(
  'closes the source and fails on %s',
  async (fault) => {
    const h = await harness()
    if (fault === 'source')
      h.source.version.mockRejectedValueOnce(Error('offline'))
    if (fault === 'write') h.capture.mockRejectedValueOnce(Error('failed'))
    if (fault === 'clock' || fault === 'unverified')
      h.capture.mockResolvedValueOnce({
        verified: fault === 'clock',
        archive: 'bad',
        startedAt: fault === 'clock' ? 1001 : 1000,
      })
    await expect(h.run()).rejects.toThrow()
    expect(h.report).not.toHaveBeenCalled()
    expect(h.source.close).toHaveBeenCalledOnce()
  },
)

it('does not treat the preflight tag as the tag saved during a remote change', async () => {
  const h = await harness()
  h.capture.mockImplementationOnce(async () => ({
    verified: true,
    archive: 'copy',
    startedAt: 1000,
    capturedVersion: 'v2',
  }))
  await h.run(2)
  expect(h.capture).toHaveBeenCalledTimes(2)
  expect(h.report.mock.calls[0][0]).not.toHaveProperty('capturedVersion')
})
it('fails a bounded watch if a write races its final copy', async () => {
  const h = await harness()
  h.capture.mockImplementationOnce(async () => {
    h.commit()
    return { verified: true, archive: 'copy', startedAt: 1000 }
  })
  await expect(h.run(1)).rejects.toThrow('UNSAVED_CHANGES')
})
it('refuses a checkpoint past its age limit at the end of capture', async () => {
  const h = await harness()
  h.capture.mockImplementationOnce(async () => {
    await h.wait(6001)
    return { verified: true, archive: 'copy', startedAt: 1000 }
  })
  await expect(h.run(1)).rejects.toThrow('INVALID_CHECKPOINT')
  expect(h.report).not.toHaveBeenCalled()
})

it.each([
  ['missing archive', 0, 0, 'INVALID_CHECKPOINT'],
  ['replaced archive', 0, 0, 'INVALID_CHECKPOINT'],
  ['stat exception', 0, 0, 'INVALID_CHECKPOINT'],
  ['slow final source read', 6001, 0, 'INVALID_CHECKPOINT'],
  ['slow archive check', 5999, 2, 'INVALID_CHECKPOINT'],
  ['clock rollback', 0, -1, 'CLOCK_CHANGED'],
  ['exact age limit', 5999, 1, null],
] as const)(
  'checks the last archive after the final source read with %s',
  async (scenario, readMs, statMs, error) => {
    const h = await harness()
    const original = {}
    let current: object | undefined = original
    h.source.version
      .mockResolvedValueOnce('v1')
      .mockImplementationOnce(async () => {
        await h.wait(readMs)
        if (scenario === 'missing archive') current = undefined
        if (scenario === 'replaced archive') current = {}
        return 'v1'
      })
    h.intact.mockImplementationOnce(async () => {
      await h.wait(statMs)
      if (scenario === 'stat exception') throw Error('private synthetic path')
      return current === original
    })
    if (error) await expect(h.run(1)).rejects.toHaveProperty('message', error)
    else await h.run(1)
    expect(h.source.version).toHaveBeenCalledTimes(2)
    expect(h.intact.mock.calls).toEqual([['copy-1000']])
    expect(h.capture).toHaveBeenCalledOnce()
    expect(h.report).toHaveBeenCalledOnce()
    expect(h.source.close).toHaveBeenCalledOnce()
  },
)

it('starts no archive check if aborted during the final source read', async () => {
  const h = await harness()
  h.source.version
    .mockResolvedValueOnce('v1')
    .mockImplementationOnce(async () => {
      h.controller.abort()
      return 'v1'
    })
  await h.run(1)
  expect(h.source.version).toHaveBeenCalledTimes(2)
  expect(h.intact).not.toHaveBeenCalled()
  expect(h.capture).toHaveBeenCalledOnce()
  expect(h.report).toHaveBeenCalledOnce()
  expect(h.wait).not.toHaveBeenCalled()
  expect(h.source.close).toHaveBeenCalledOnce()
})
