import { it, expect } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execute } from '../server/service'

it('serializes concurrent local logins without losing authenticated reads', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'curnul-lock-'))
  try {
    const name = 'Demo Owner',
      password = randomUUID()
    const registered = await execute(
      { action: 'register', organization: 'Demo', name, password },
      '',
      dir,
    )
    if (!registered.body.ok || !registered.body.workspace)
      throw Error('fixture')
    const code = registered.body.workspace.code
    const logins = Array.from({ length: 3 }, () =>
      execute({ action: 'login', name, password, code }, '', dir),
    )
    const reads = Array.from({ length: 17 }, () =>
      execute({ action: 'state' }, registered.cookie, dir),
    )
    const results = await Promise.allSettled([...logins, ...reads])
    const ok = results.filter(
      (r) =>
        r.status === 'fulfilled' &&
        r.value.body.ok &&
        r.value.body.workspace?.code === code,
    ).length
    const conflicts = results.filter(
      (r) => r.status === 'rejected' && r.reason?.message === 'CONFLICT',
    ).length
    console.log('Local lock drill', { ok, conflicts })
    expect(ok).toBe(20)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}, 30000)
