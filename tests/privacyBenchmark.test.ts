import { execFileSync } from 'node:child_process'
import { expect, it } from 'vitest'

// Public regression bounds. These cases are no longer blind after publication.
// Keep misses and false alarms separate so one cannot offset the other.
it('reports fixed public samples without increasing misses or false alarms', () => {
  const raw = execFileSync(process.execPath, ['scripts/evaluate-privacy.mjs'], {
    encoding: 'utf8',
  })
  const reports = JSON.parse(raw)
  const limits = {
    cases: [86, 81, 5, 0],
    challenge: [60, 59, 1, 0],
    validation: [72, 72, 0, 0],
  }
  expect(Object.keys(reports)).toEqual(Object.keys(limits))
  for (const [name, [total, exact, fp, fn]] of Object.entries(limits)) {
    const report = reports[name]
    expect(report.total).toBe(total)
    expect(report.exact).toBeGreaterThanOrEqual(exact)
    expect(report.binary.fn).toBeLessThanOrEqual(fn)
    expect(report.binary.fp).toBeLessThanOrEqual(fp)
    expect(Object.keys(report.categories)).toHaveLength(6)
    expect(Object.keys(report).sort()).toEqual([
      'binary',
      'categories',
      'exact',
      'sha256',
      'total',
    ])
  }
})
