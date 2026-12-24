import { it, expect } from 'vitest'
import { copyFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createInterface } from 'node:readline'
import { spawn, spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  mkdtempSync,
  mkdirSync,
  rmSync,
  truncateSync,
  existsSync,
  readdirSync,
} from 'node:fs'
import { execute } from '../server/service'

it(
  'recovers after losing the whole source and quarantines the gap from a damaged latest checkpoint',
  { timeout: 90000 },
  async () => {
    const root = mkdtempSync(join(tmpdir(), 'curnul-loss-'))
    const dir = join(root, 'live'),
      archive = join(root, 'vault'),
      dest = join(root, 'recovery')
    const pass = randomUUID(),
      password = randomUUID(),
      replacement = randomUUID()
    const name = 'Synthetic recovery owner'
    try {
      mkdirSync(dir)
      mkdirSync(archive)
      const created = await execute(
        {
          action: 'register',
          name,
          password,
          organization: 'Synthetic loss drill',
        },
        '',
        dir,
      )
      const w = created.body.ok && created.body.workspace
      if (!w || !created.cookie) throw Error('fixture')
      const code = w.code
      const call = async (action: string, fields: object) => {
        const { body } = await execute(
          { action, ...fields, actorId: w.actor.id, sessionTag: w.sessionTag },
          created.cookie,
          dir,
        )
        if (!body.ok || !body.workspace) throw Error('fixture write')
        return body.workspace
      }
      const add = (i: number) =>
        call('create', {
          title: 'Synthetic event ' + i,
          evidence: 'Test only',
          source: 'Demo ' + i,
          role: 'test',
          requestId: 'loss-' + i,
        })
      const run = (
        op: string,
        location = archive,
        expected = 0,
        age?: string,
        advance = false,
        other?: string,
      ) => {
        const restoring = op === 'restore'
        const cli =
          restoring || op === 'compare'
            ? 'scripts/workspace-dr.mjs'
            : 'scripts/checkpoints.mjs'
        const env = {
          ...process.env,
          NODE_NO_WARNINGS: '1',
          CURNUL_DR_DIR: restoring ? dest : dir,
          CURNUL_BACKUP_PASSPHRASE: pass,
          CURNUL_NEW_OWNER_PASSWORD: replacement,
          CURNUL_DR_MAX_AGE_MINUTES: age,
        }
        const r = spawnSync(
          process.execPath,
          [
            ...(advance
              ? [
                  '--import',
                  'data:text/javascript,' +
                    encodeURIComponent(
                      'const real=Date.now.bind(Date); Date.now=()=>real()+3600000',
                    ),
                ]
              : []),
            cli,
            op,
            'local',
            code,
            location,
            ...(other ? [other] : []),
          ],
          { timeout: 35000, env, encoding: 'utf8' },
        )
        const output = r.stdout + r.stderr
        for (const secret of [pass, password, replacement, name, code, root])
          expect(output.includes(secret)).toBe(false)
        expect(r.status).toBe(expected)
        return r.stdout ? JSON.parse(r.stdout) : null
      }
      expect(run('inspect', archive, 1)).toMatchObject({
        verified: false,
        available: 0,
      })
      expect(run('capture', dir, 1)).toBeNull()
      expect(run('capture', process.cwd(), 1)).toBeNull()
      expect(run('capture', archive, 1, '0')).toBeNull()
      await call('setPilot', { locked: true, revision: 0 })
      const first = await add(1)
      const safe = run('capture')
      expect(safe).toMatchObject({ verified: true, items: 1 })
      await add(2)
      const latest = run('capture')
      expect(latest).toMatchObject({ verified: true, items: 2 })
      expect(run('inspect', archive, 0, '60')).toMatchObject({
        archive: latest.archive,
        overdue: false,
        skipped: 0,
      })
      expect(run('inspect', archive, 2, '1', true)).toMatchObject({
        archive: latest.archive,
        overdue: true,
        skipped: 0,
      })
      // Even a valid archive must not inherit a newer generation's date.
      copyFileSync(join(archive, safe.archive), join(archive, latest.archive))
      expect(run('inspect', archive, 2)).toMatchObject({
        skipped: 1,
        archive: safe.archive,
      })
      // A second operator target watches commits independently of the
      // periodic archive. The source disappears only after a verified copy.
      const mirror = join(root, 'mirror')
      mkdirSync(mirror)
      const watcher = spawn(
        process.execPath,
        ['scripts/checkpoints.mjs', 'watch', 'local', code, mirror, '1', '3'],
        {
          env: {
            ...process.env,
            NODE_NO_WARNINGS: '1',
            CURNUL_DR_DIR: dir,
            CURNUL_BACKUP_PASSPHRASE: pass,
            CURNUL_DR_MAX_AGE_MINUTES: '60',
          },
          windowsHide: true,
          timeout: 65000,
        },
      )
      const finished = once(watcher, 'close')
      const reports = createInterface({ input: watcher.stdout })
      const lines = reports[Symbol.asyncIterator]()
      let before: typeof w
      try {
        const baseline = await lines.next()
        if (baseline.done) throw Error('Watcher failed to create baseline')
        expect(JSON.parse(baseline.value)).toMatchObject({
          verified: true,
          items: 2,
        })
        before = await add(3)
        const updated = await lines.next()
        if (updated.done) throw Error('Watcher missed committed write')
        expect(JSON.parse(updated.value)).toMatchObject({
          verified: true,
          items: 3,
        })
        expect((await finished)[0]).toBe(0)
        expect(readdirSync(mirror)).toHaveLength(2)
      } finally {
        reports.close()
        if (watcher.exitCode === null && watcher.signalCode === null)
          watcher.kill()
        await finished
      }
      const lostAt = Date.now()
      const started = performance.now()
      // Only disposable synthetic data inside the directory created above.
      rmSync(dir, { recursive: true })
      truncateSync(join(archive, latest.archive), 24)
      const candidate = run('inspect', archive, 2)
      expect(candidate).toMatchObject({
        verified: true,
        archive: safe.archive,
        items: 1,
        skipped: 1,
        available: 2,
      })
      expect(existsSync(dir)).toBe(false)
      expect(existsSync(dest)).toBe(false)
      expect(readdirSync(archive)).toHaveLength(2)
      const fresh = run('restore', join(archive, candidate.archive)).workspace
      expect(fresh !== code).toBe(true)
      const login = await execute(
        { action: 'login', code: fresh, name, password: replacement },
        '',
        dest,
      )
      const recovered = login.body.ok && login.body.workspace
      if (!recovered || !login.cookie) throw Error('restore login')
      expect(recovered.pilot.locked).toBe(true)
      expect(recovered.items.map((i) => i.id)).toEqual(
        first.items.map((i) => i.id),
      )
      const gap = before.items.filter(
        (item) => !recovered.items.some((x) => x.id === item.id),
      )
      expect(gap.map((i) => i.title).sort()).toEqual([
        'Synthetic event 2',
        'Synthetic event 3',
      ])
      const stale = await execute(
        { action: 'state' },
        fresh + created.cookie.slice(code.length),
        dest,
      )
      expect(stale.body.ok && stale.body.workspace === null).toBe(true)
      const fallbackMs = Math.round(performance.now() - started)
      const complete = run('inspect', mirror, 0, '60')
      expect(complete).toMatchObject({
        verified: true,
        items: 3,
        overdue: false,
      })
      const delta = run(
        'compare',
        join(archive, candidate.archive),
        0,
        undefined,
        false,
        join(mirror, complete.archive),
      )
      expect(delta).toMatchObject({
        verified: true,
        checkpointOrder: 'forward',
        items: {
          added: 2,
          missing: 0,
          unchanged: 1,
          advanced: 0,
          regressed: 0,
          diverged: 0,
        },
        events: { before: 1, after: 3 },
      })
      expect(existsSync(dir)).toBe(false)
      const restored = run('restore', join(mirror, complete.archive)).workspace
      expect(restored !== fresh && restored !== code).toBe(true)
      const next = await execute(
        { action: 'login', code: restored, name, password: replacement },
        '',
        dest,
      )
      const full = next.body.ok && next.body.workspace
      if (!full || !next.cookie) throw Error('Mirror login failed')
      expect(full.pilot.locked).toBe(true)
      expect(full.items).toHaveLength(3)
      for (const original of before.items) {
        const matches = full.items.filter((item) => item.id === original.id)
        expect(matches).toHaveLength(1)
        expect(matches[0]).toMatchObject({
          title: original.title,
          role: original.role,
          evidence: original.evidence,
          source: original.source,
          state: 'expired',
          granted: false,
          confirmed: false,
          shared: false,
        })
        expect(matches[0].history.slice(0, original.history.length)).toEqual(
          original.history,
        )
      }
      const oldSession = await execute(
        { action: 'state' },
        restored + created.cookie.slice(code.length),
        dest,
      )
      expect(oldSession.body.ok && oldSession.body.workspace === null).toBe(
        true,
      )
      const resumed = await execute(
        {
          action: 'create',
          title: 'Synthetic post-restore',
          evidence: 'Test only',
          source: 'Demo new',
          role: 'test',
          requestId: 'loss-new',
          actorId: full.actor.id,
          sessionTag: full.sessionTag,
        },
        next.cookie,
        dest,
      )
      expect(resumed.body.ok && resumed.body.workspace?.items.length).toBe(4)
      console.info(
        'Synthetic source loss',
        JSON.stringify({
          recoveryMs: Math.round(performance.now() - started),
          checkpointAgeAtLossMs: lostAt - safe.startedAt,
          fallbackMs,
          fallbackMissing: gap.length,
          mirrorAgeAtLossMs: lostAt - complete.startedAt,
          recoveredItems: full.items.length,
          missingItems: before.items.length - full.items.length,
        }),
      )
      truncateSync(join(archive, safe.archive), 24)
      expect(run('inspect', archive, 1)).toMatchObject({
        verified: false,
        skipped: 2,
      })
    } finally {
      rmSync(root, { recursive: true, force: true })
    }
  },
)
