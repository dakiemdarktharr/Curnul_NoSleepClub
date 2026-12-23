import { it, expect } from 'vitest'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { execute } from '../server/service'
import { pilot } from '../server/pilot'

it.each([3840, 4096])(
  'applies the full lock or rolls it back at %i KiB',
  async (kb) => {
    const dir = await mkdtemp(join(tmpdir(), 'curnul-pilot-'))
    try {
      const r = await execute(
        {
          action: 'register',
          name: 'Demo Owner',
          organization: 'Synthetic capacity',
          password: randomUUID(),
        },
        '',
        dir,
      )
      if (!r.body.ok || !r.body.workspace || !r.cookie) throw Error('register')
      const { code, actor, sessionTag } = r.body.workspace
      const session = { actorId: actor.id, sessionTag }
      await execute(
        {
          ...session,
          action: 'create',
          requestId: randomUUID(),
          title: 'Sample review',
          source: 'Sample ticket',
          role: 'write',
          evidence: 'Example case',
        },
        r.cookie,
        dir,
      )
      const file = join(dir, code + '.sqlite')
      const db = new DatabaseSync(file)
      try {
        // Model an existing approved row, then fill the remaining pages with inert fixture bytes.
        db.exec(`UPDATE work_items SET data=json_set(data,'$.granted',json('true'),'$.confirmed',json('true'),'$.shared',json('true'),'$.state','verified');
 CREATE TABLE padding (bytes BLOB)`)
        const page = Number(db.prepare('PRAGMA page_size').get()!.page_size)
        const size = () =>
          Number(db.prepare('PRAGMA page_count').get()!.page_count) * page
        const target = kb * 1024
        const put = db.prepare('INSERT INTO padding VALUES (zeroblob(?))')
        put.run(target - size() - page * 6)
        while (size() < target) put.run(Math.floor(page / 3))
        expect(size()).toBe(target)
      } finally {
        db.close()
      }
      const change = execute(
        { ...session, action: 'setPilot', locked: true, revision: 0 },
        r.cookie,
        dir,
      )
      const full = kb === 4096
      if (full) await expect(change).rejects.toThrow('CAPACITY')
      else {
        expect((await change).body.ok).toBe(true)
        // Restoring publication rights must not consume the revocation reserve.
        await expect(
          execute(
            { ...session, action: 'setPilot', locked: false, revision: 1 },
            r.cookie,
            dir,
          ),
        ).rejects.toThrow('CAPACITY')
      }
      const copy = new DatabaseSync(file, { readOnly: true })
      try {
        expect(pilot(copy)).toEqual({ locked: !full, revision: full ? 0 : 1 })
        expect(
          JSON.parse(
            String(copy.prepare('SELECT data FROM work_items').get()!.data),
          ),
        ).toMatchObject({ confirmed: true, granted: full, shared: full })
        expect(
          copy
            .prepare("SELECT count(*) n FROM auth_log WHERE action='setPilot'")
            .get()!.n,
        ).toBe(full ? 0 : 1)
        expect(
          copy
            .prepare(
              "SELECT count(*) n FROM work_history WHERE json_extract(event,'$.action')='pilotLock'",
            )
            .get()!.n,
        ).toBe(full ? 0 : 1)
      } finally {
        copy.close()
      }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  },
)
