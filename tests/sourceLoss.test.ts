import { it, expect } from 'vitest'
import { copyFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { spawnSync } from 'node:child_process'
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
      ) => {
        const restoring = op === 'restore'
        const cli = restoring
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
      const before = await add(3)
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
      const resumed = await execute(
        {
          action: 'create',
          title: 'Synthetic post-restore',
          evidence: 'Test only',
          source: 'Demo new',
          role: 'test',
          requestId: 'loss-new',
          actorId: recovered.actor.id,
          sessionTag: recovered.sessionTag,
        },
        login.cookie,
        dest,
      )
      expect(resumed.body.ok && resumed.body.workspace?.items.length).toBe(2)
      console.info(
        'Synthetic source loss',
        JSON.stringify({
          recoveryMs: Math.round(performance.now() - started),
          checkpointAgeAtLossMs: lostAt - safe.startedAt,
          missingItems: gap.length,
          recoveredItems: recovered.items.length,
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
