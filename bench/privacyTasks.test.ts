// Local synthetic microbenchmark. No network, persistent data or user sessions.
import { DatabaseSync } from 'node:sqlite'
import { it, expect } from 'vitest'
import { initWork } from '../server/work'
import { privacyTasks, privacyCases } from '../server/privacyCases'
import { revisionPrivacy } from '../server/revisionPrivacy'
import type { Item, Actor } from '../shared/work'

it('measures privacy projections on a large synthetic history', () => {
  const db = new DatabaseSync(':memory:')
  try {
    const owner: Actor = { id: 'o', name: 'Demo owner', role: 'owner' }
    const author: Actor = { id: 'a', name: 'Demo author', role: 'member' }
    db.exec(
      'CREATE TABLE accounts(id TEXT PRIMARY KEY,name TEXT,role TEXT,enabled INTEGER)',
    )
    for (const user of [owner, author])
      db.prepare('INSERT INTO accounts VALUES(?,?,?,1)').run(
        user.id,
        user.name,
        user.role,
      )
    initWork(db)
    const bytes = () =>
      Number(
        db
          .prepare(
            'SELECT page_count*page_size AS n FROM pragma_page_count(),pragma_page_size()',
          )
          .get()!.n,
      )
    const items: Item[] = []
    const write = db.prepare('INSERT INTO work_items(id,data) VALUES(?,?)')
    const history = db.prepare(
      'INSERT INTO work_history(item,actor,actor_role,event,revision) VALUES(?,?,?,?,?)',
    )
    while (bytes() < 3.5 * 1024 * 1024) {
      const id = 'demo-' + items.length
      const item: Item = {
        updated: '2026-12-24T00:00:00Z',
        confirmed: true,
        granted: false,
        shared: false,
        id,
        version: 8,
        authorId: author.id,
        author: author.name,
        role: 'test',
        source: id,
        title: 'Demo',
        reviewer: '',
        note: '',
        evidence: 'Example '.repeat(80),
        history: [],
        state: 'pending',
      }
      items.push(item)
      write.run(id, JSON.stringify(item))
      for (let version = 1; version <= 8; version++) {
        history.run(
          id,
          author.id,
          author.role,
          JSON.stringify({
            action: version === 1 ? 'create' : 'revise',
            version,
          }),
          JSON.stringify({
            ...item,
            version,
            title: version === 1 ? 'demo@example.invalid' : 'Demo',
          }),
        )
      }
    }
    db.exec(
      'CREATE TABLE privacy_cases(item TEXT,version INTEGER,digest TEXT,status TEXT,revision INTEGER,PRIMARY KEY(item,version))',
    )
    const assign = db.prepare(
      "INSERT INTO privacy_cases VALUES(?,?,?,'assigned',1)",
    )
    const measure = (label: string, run: () => number, expected: number) => {
      const times: number[] = []
      for (let i = 0; i < 21; i++) {
        const start = performance.now()
        const n = run()
        const time = performance.now() - start
        expect(n).toBe(expected)
        if (i) times.push(time)
      }
      times.sort((a, b) => a - b)
      console.log({
        label,
        bytes: bytes(),
        records: items.length,
        versions: items.length * 8,
        medianMs: (times[9] + times[10]) / 2,
        p90Ms: times[17],
      })
    }
    const tasks = () => privacyTasks(db, author, items, 'synthetic').length
    measure('no assignments', tasks, 0)
    const report = revisionPrivacy(
      db,
      owner,
      items,
      (item, version, _, digest) => {
        assign.run(item.id, version, digest)
      },
    )
    expect(report.unreadable).toBe(0)
    expect(bytes()).toBeLessThan(4 * 1024 * 1024)
    measure('one per record', tasks, items.length)
    measure(
      'owner scan',
      () =>
        privacyCases(db, owner, items, { action: 'privacyCases' }, 'synthetic')
          .cases.length,
      items.length,
    )
  } finally {
    db.close()
  }
}, 60000)
