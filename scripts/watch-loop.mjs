import { setTimeout as delay } from 'node:timers/promises'

// Sequential polling gives one in-flight capture per watcher. Remember the
// local data version from before the copy or the actual downloaded Blob tag.
export async function watchLoop({
  source,
  capture,
  report,
  signal,
  intervalMs,
  intact = async () => true,
  maxAgeMs,
  now = Date.now,
  wait = delay,
  cycles = Infinity,
}) {
  let saved, startedAt, last
  try {
    for (let n = 0; n < cycles && !signal.aborted; n++) {
      const version = await source.version()
      if (signal.aborted) break
      const age = startedAt === undefined ? 0 : now() - startedAt
      if (age < 0) throw Error('CLOCK_CHANGED')
      if (
        version !== saved ||
        (maxAgeMs && age >= maxAgeMs / 2) ||
        !(await intact(last))
      ) {
        const { capturedVersion, ...result } = await capture()
        const ageAtPublish = now() - result.startedAt
        if (
          result.verified !== true ||
          !Number.isSafeInteger(result.startedAt) ||
          ageAtPublish < 0 ||
          (maxAgeMs && ageAtPublish > maxAgeMs) ||
          (startedAt !== undefined && result.startedAt <= startedAt)
        )
          throw Error('INVALID_CHECKPOINT')
        last = result.archive
        saved = capturedVersion ?? version
        startedAt = result.startedAt
        report(result)
      }
      if (n + 1 === cycles && !signal.aborted) {
        if ((await source.version()) !== saved) throw Error('UNSAVED_CHANGES')
        if (signal.aborted) break
        // The final source read and archive check can both take time.
        let present
        try {
          present = await intact(last)
        } catch {
          throw Error('INVALID_CHECKPOINT')
        }
        const finalAge = now() - startedAt
        if (finalAge < 0) throw Error('CLOCK_CHANGED')
        if (!present || (maxAgeMs && finalAge > maxAgeMs))
          throw Error('INVALID_CHECKPOINT')
      }
      if (n + 1 < cycles && !signal.aborted) {
        try {
          await wait(intervalMs, undefined, { signal })
        } catch (error) {
          if (!signal.aborted) throw error
        }
      }
    }
  } finally {
    source.close()
  }
}
