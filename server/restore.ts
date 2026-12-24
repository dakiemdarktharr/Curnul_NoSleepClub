// Node 24 offline reset. The caller supplies a trusted, unpublished staging
// copy and must discard it on any error, including a post-commit VACUUM error.
import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'

const required = {
  meta: 'organization workspace_code',
  accounts: 'id name normalized role salt secret enabled failures blockedUntil',
  sessions: 'digest uid expiry',
  invites: 'digest role expiry',
  auth_log: 'at actor action target',
  work_items: 'id data author source contribution_role project_scope?',
  work_history: 'seq item actor actor_role event revision',
  work_retries: 'actor request_id fingerprint item version',
}
const known: Record<string, string> = {
  ...required,
  privacy_cases: 'item version digest status revision due_at?',
  work_dependencies: 'item requires',
  status_passes: 'item digest anchor expires',
  cost_scenarios: 'revision saved scenario',
  workspace_pilot: 'id locked revision guard?',
  workspace_access: 'uid revision',
  account_recovery: 'uid digest expiry',
  federated_accounts: 'uid binding',
  retired_accounts: 'uid',
  account_totp: 'uid sealed active expires last_step session',
  projects: 'id name revision controlled?',
  project_authorities: 'project_id uid role amount_limit expires checked_at? max_age_hours?',
  project_members: 'project_id uid role?',
  review_declines: 'item reviewer start version revision',
  review_responses: 'item booking reviewer start version revision status',
  review_availability: 'uid revision checked_at starts manual?',
  review_slots: 'item reviewer start version revision booking?',
  review_pairs: 'item version booking revision secondary cosigned',
  review_pair_declines: 'item version reviewer start',
  review_notices: 'uid id start',
  feed_receipt: 'log_id release rows',
  intake_events: 'source id title version?',
  intake_links:
    'ticket sop confirmed_by confirmed_at link_id? linked_revision?',
  intake_corrections:
    'revision link_id ticket sop confirmed_by confirmed_at corrected_by at reason',
  intake_changes:
    'revision source id before after version at actor link_id ticket sop confirmed_by confirmed_at',
  nominations:
    'id uid link_id ticket sop role title owner_id created state reason item_id project_id?',
  assessment_votes: 'revision case_id actor slot decision clause created',
  assessment_locks: 'revision labels actor created',
  assessment_vote_archive:
    'revision case_id actor slot decision clause created invalidated departing',
  assessment_scores: 'revision at results manifest',
  // A stopped batch stays retired. No credential, free text or user ID is copied here.
  trial_stops: 'revision stopped reason completed',
  vnpt_evaluation: 'revision case_id started decision clause config',
  vnpt_timing: 'revision case_id elapsed_ms',
  vnpt_invoices: 'trial revision total_vnd billed at',
  trial_releases: 'revision released',
  trial_claims:
    'revision case_id arm actor token stage state started claimed submitted decision clause',
}

function invalid(): never {
  throw Error('INVALID_ARCHIVE')
}

function checkIntegrity(db: DatabaseSync) {
  const results = db.prepare('PRAGMA integrity_check').all()
  if (
    results.length !== 1 ||
    results[0].integrity_check !== 'ok' ||
    db.prepare('PRAGMA foreign_key_check').get()
  )
    invalid()
}

// Reject unknown application storage rather than propagating unrecognized
// credentials or authority. Optional columns cover earlier fixture versions.
function schema(db: DatabaseSync) {
  if (
    db
      .prepare(
        "SELECT 1 FROM pragma_database_list WHERE name NOT IN ('main','temp')",
      )
      .get() ||
    db.prepare('SELECT 1 FROM sqlite_temp_schema').get() ||
    db
      .prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger','view')")
      .get()
  )
    invalid()
  const tables = new Set<string>()
  const columns = db.prepare('SELECT name FROM pragma_table_xinfo(?)')
  for (const row of db
    .prepare(
      "SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'",
    )
    .all()) {
    const name = String(row.name)
    if (!Object.hasOwn(known, name)) invalid()
    const actual = new Set(columns.all(name).map((col) => String(col.name)))
    if (
      name === 'project_authorities' &&
      actual.has('checked_at') !== actual.has('max_age_hours')
    )
      invalid()
    for (const token of known[name].split(' ')) {
      const optional = token.endsWith('?')
      if (!actual.delete(optional ? token.slice(0, -1) : token) && !optional)
        invalid()
    }
    if (actual.size) invalid()
    tables.add(name)
  }
  if (Object.keys(required).some((name) => !tables.has(name))) invalid()
  if (
    tables.has('work_dependencies') &&
    db.prepare(`
      SELECT 1 FROM work_dependencies d
      LEFT JOIN work_items a ON a.id=d.item
      LEFT JOIN work_items b ON b.id=d.requires
      GROUP BY d.item
      HAVING count(*)>12 OR count(DISTINCT d.requires)<>count(*)
        OR count(a.id)<>count(*) OR count(b.id)<>count(*)
        OR max(d.item=d.requires) OR max(typeof(d.item)<>'text' OR typeof(d.requires)<>'text')
    `).get()
  ) invalid()
  if (
    tables.has('projects') !== tables.has('project_members') ||
    tables.has('project_authorities') !==
      columns.all('projects').some((col) => col.name === 'controlled') ||
    tables.has('assessment_votes') !== tables.has('assessment_locks') ||
    (tables.has('assessment_scores') && !tables.has('assessment_locks'))
  )
    invalid()
  return tables
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(
      password,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 180 * 1024 * 1024 },
      (error, key) => (error ? reject(error) : resolve(key)),
    )
  })
}

function expireWork(
  db: DatabaseSync,
  actorId: string,
  name: string,
  at: string,
) {
  const update = db.prepare('UPDATE work_items SET data=? WHERE id=?')
  const append = db.prepare(
    "INSERT INTO work_history(item,actor,actor_role,event,revision) VALUES(?,?,'owner',?,?)",
  )
  const records = db
    .prepare(
      `
    SELECT w.id,w.data,a.name AS author_name FROM work_items w
      LEFT JOIN accounts a ON a.id=w.author
  `,
    )
    .all()
  for (const row of records) {
    const item = JSON.parse(String(row.data))
    if (
      !item ||
      typeof item !== 'object' ||
      item.id !== row.id ||
      !row.author_name ||
      item.author !== row.author_name ||
      !Number.isSafeInteger(item.version) ||
      item.version < 1 ||
      !['pending', 'changes', 'declined', 'verified', 'expired'].includes(
        item.state,
      )
    )
      invalid()
    const changed =
      item.state !== 'expired' ||
      item.assignedReviewer !== undefined ||
      item.confirmed !== false ||
      item.granted !== false ||
      item.shared !== false ||
      item.note !== '' ||
      item.reviewer !== ''
    if (!changed) continue
    if (!Number.isSafeInteger(item.version + 1)) invalid()
    delete item.assignedReviewer
    delete item.appeal
    delete item.appealExcluded
    Object.assign(item, {
      state: 'expired',
      reviewer: '',
      note: '',
      confirmed: false,
      granted: false,
      shared: false,
      updated: at,
      version: item.version + 1,
    })
    const revision = JSON.stringify(item)
    update.run(revision, row.id)
    append.run(
      row.id,
      actorId,
      JSON.stringify({
        action: 'restore',
        actor: name,
        version: item.version,
        at,
        note: '',
      }),
      revision,
    )
  }
}

function retireVotes(db: DatabaseSync, at: string) {
  // Never carry an unfinished vote into a new authority context. Keep the
  // archive and all locked revisions, including their scoring manifests.
  const unlocked =
    'NOT EXISTS (SELECT 1 FROM assessment_locks l WHERE l.revision=assessment_votes.revision)'
  if (!db.prepare(`SELECT 1 FROM assessment_votes WHERE ${unlocked}`).get())
    return
  db.exec(`
    CREATE TABLE IF NOT EXISTS assessment_vote_archive (
      revision TEXT NOT NULL, case_id TEXT NOT NULL, actor TEXT NOT NULL,
      slot INTEGER NOT NULL, decision TEXT NOT NULL, clause INTEGER NOT NULL,
      created TEXT NOT NULL, invalidated TEXT NOT NULL, departing TEXT NOT NULL
    ) STRICT
  `)
  db.prepare(
    `
    INSERT INTO assessment_vote_archive
      (revision,case_id,actor,slot,decision,clause,created,invalidated,departing)
    SELECT revision,case_id,actor,slot,decision,clause,created,?,actor FROM assessment_votes
    WHERE ${unlocked}
  `,
  ).run(at)
  db.exec(`DELETE FROM assessment_votes WHERE ${unlocked}`)
}

// Offline migration for the single-cohort trial format. Reject ambiguous
// histories before deleting the only copy of the decisions in staging.
function preserveTrialStop(db: DatabaseSync, tables: Set<string>, at: string) {
  const rows = db
    .prepare(
      "SELECT revision,case_id,decision FROM trial_claims WHERE state='closed'",
    )
    .all()
  if (!rows.length) return
  if (
    !tables.has('assessment_locks') ||
    rows.length > 90 ||
    new Set(rows.map((r) => r.revision)).size !== 1
  )
    invalid()
  const locks = db.prepare('SELECT revision,labels FROM assessment_locks').all()
  if (locks.length !== 1) invalid()
  const { revision, labels } = locks[0]
  const gold = new Map<string, { decision: string }>(JSON.parse(String(labels)))
  if (gold.size !== 30) invalid()
  // Legacy bot decisions can predate automatic stops. Check the same
  // cohort before dropping provider data, without inflating human counts.
  const provider = tables.has('vnpt_evaluation')
    ? db
        .prepare(
          "SELECT case_id,decision FROM vnpt_evaluation WHERE revision=? AND decision NOT IN ('pending','failed')",
        )
        .all(rows[0].revision)
    : []
  let unsafe = false
  for (const row of [...rows, ...provider]) {
    const reference = gold.get(String(row.case_id))?.decision
    const final = String(row.decision)
    if (
      !reference ||
      ![reference, final].every((d) =>
        ['same', 'changed', 'uncertain'].includes(d),
      )
    )
      invalid()
    if (
      (final === 'same' && reference === 'changed') ||
      (reference === 'uncertain' && final !== 'uncertain')
    )
      unsafe = true
  }
  if (!unsafe) return
  db.exec(
    'CREATE TABLE IF NOT EXISTS trial_stops(revision TEXT PRIMARY KEY, stopped INTEGER NOT NULL, reason TEXT NOT NULL, completed INTEGER NOT NULL) STRICT',
  )
  const detected = Date.parse(at)
  if (
    db
      .prepare(
        "INSERT INTO trial_stops(revision,stopped,reason,completed) VALUES(?,?,'unsafe',?) ON CONFLICT DO NOTHING",
      )
      .run(revision, detected, rows.length).changes
  )
    db.prepare(
      "INSERT INTO auth_log(at,actor,action,target) VALUES(?,'system','stopTrials',?)",
    ).run(
      at,
      JSON.stringify({
        at: detected,
        reason: 'unsafe',
        completed: rows.length,
      }),
    )
}

export async function resetForRestore(
  db: DatabaseSync,
  source: string,
  destination: string,
  password: string,
): Promise<void> {
  if (
    [source, destination].some(
      (code) => typeof code !== 'string' || !/^[a-f0-9]{20}$/.test(code),
    ) ||
    source === destination ||
    typeof password !== 'string' ||
    password.trim().length < 12 ||
    password.length > 128
  )
    throw Error('INVALID_INPUT')
  if (db.isTransaction) throw Error('INVALID_STATE')
  db.exec(
    'PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA secure_delete=ON;',
  )
  const mode = db.prepare('PRAGMA journal_mode=DELETE').get()?.journal_mode
  if (mode !== 'delete' && mode !== 'memory') invalid()
  db.exec('BEGIN IMMEDIATE')
  try {
    const tables = schema(db)
    checkIntegrity(db)
    const metadata = db.prepare('SELECT workspace_code FROM meta').all()
    if (metadata.length !== 1 || metadata[0].workspace_code !== source)
      throw Error('WORKSPACE_MISMATCH')
    const owners = db
      .prepare(
        "SELECT id,name,normalized,salt,secret,enabled FROM accounts WHERE role='owner'",
      )
      .all()
    if (owners.length !== 1 || owners[0].enabled !== 1) invalid()
    const { id, name, normalized, salt, secret } = owners[0]
    if (
      typeof id !== 'string' ||
      !id ||
      typeof name !== 'string' ||
      !name.trim() ||
      normalized !== name.toLowerCase() ||
      typeof salt !== 'string' ||
      !/^[a-f0-9]{32}$/.test(salt) ||
      typeof secret !== 'string' ||
      !/^[a-f0-9]{128}$/.test(secret)
    )
      invalid()
    if (
      timingSafeEqual(await derive(password, salt), Buffer.from(secret, 'hex'))
    )
      throw Error('INVALID_INPUT')
    const newSalt = randomBytes(16).toString('hex')
    const digest = await derive(password, newSalt)
    const at = new Date().toISOString()
    if (tables.has('federated_accounts'))
      db.exec('DELETE FROM federated_accounts')
    if (tables.has('retired_accounts'))
      db.exec('DELETE FROM retired_accounts')
    // Preserve dual control, but retire the old workspace's identities and
    // pending request. Only a new roster can review a fresh request.
    if (
      tables.has('workspace_pilot') &&
      db
        .prepare(
          "SELECT 1 FROM pragma_table_info('workspace_pilot') WHERE name='guard'",
        )
        .get()
    ) {
      const current = db
        .prepare('SELECT locked,revision,guard FROM workspace_pilot WHERE id=1')
        .get()
      if (
        !current ||
        (current.locked !== 0 && current.locked !== 1) ||
        typeof current.revision !== 'number' ||
        !Number.isSafeInteger(current.revision) ||
        current.revision < 0
      )
        invalid()
      if (current.guard !== null) {
        if (!current.locked || !Number.isSafeInteger(current.revision + 1))
          invalid()
        let guard: unknown
        try {
          guard = JSON.parse(String(current.guard))
        } catch {
          invalid()
        }
        if (
          !guard ||
          typeof guard !== 'object' ||
          Array.isArray(guard) ||
          ('organization' in guard && guard.organization !== true)
        )
          invalid()
        // Mirror pilot.ts validation here. The offline Node CLI cannot
        // import the server's bundled module graph.
        const { roster, retired, pendingUntil } = guard as Record<string, unknown>
        if (
          !Array.isArray(roster) ||
          !Array.isArray(retired) ||
          ![...roster, ...retired].every((id) => typeof id === 'string' && id) ||
          new Set([...roster, ...retired]).size !== roster.length + retired.length ||
          (pendingUntil !== null &&
            (typeof pendingUntil !== 'number' ||
              !Number.isSafeInteger(pendingUntil) ||
              pendingUntil <= 0))
        )
          invalid()
        db.prepare(
          'UPDATE workspace_pilot SET guard=?,revision=revision+1 WHERE id=1',
        ).run(
          JSON.stringify({
            roster: [],
            retired: [],
            pendingUntil: null,
            ...('organization' in guard && { organization: true }),
          }),
        )
      }
    }
    // A new owner must reassess saved findings in the restored workspace.
    if (tables.has('privacy_cases')) db.exec('DELETE FROM privacy_cases')
    if (tables.has('status_passes')) db.exec('DELETE FROM status_passes')
    if (tables.has('account_totp')) db.exec('DELETE FROM account_totp')
    if (tables.has('account_recovery')) db.exec('DELETE FROM account_recovery')
    if (tables.has('workspace_access')) db.exec('DELETE FROM workspace_access')
    db.exec(`
      DELETE FROM sessions;
      DELETE FROM invites;
      DELETE FROM work_retries;
      UPDATE accounts SET enabled=0,secret='',salt='',failures=0,blockedUntil=0;
    `)
    if (
      db
        .prepare(
          "UPDATE accounts SET enabled=1,salt=?,secret=? WHERE id=? AND role='owner'",
        )
        .run(newSalt, digest.toString('hex'), id).changes !== 1
    )
      invalid()
    if (tables.has('project_authorities'))
      db.exec('DELETE FROM project_authorities')
    if (tables.has('projects'))
      db.exec(
        'DELETE FROM project_members; UPDATE projects SET revision=revision+1',
      )
    if (tables.has('review_declines')) db.exec('DELETE FROM review_declines')
    if (tables.has('review_pair_declines')) db.exec('DELETE FROM review_pair_declines')
    if (tables.has('review_responses')) db.exec('DELETE FROM review_responses')
    if (tables.has('review_availability')) db.exec('DELETE FROM review_availability')
    if (tables.has('review_slots')) db.exec('DELETE FROM review_slots')
    // Keep the version requirement, never the prior booking or approval.
    if (tables.has('review_pairs'))
      db.exec("UPDATE review_pairs SET booking='', revision=0, secondary='', cosigned=0")
    if (tables.has('review_notices')) db.exec('DELETE FROM review_notices')
    if (tables.has('feed_receipt')) db.exec('DELETE FROM feed_receipt')
    if (tables.has('nominations')) {
      db.exec(`
        UPDATE nominations SET state='cancelled' WHERE state IN ('offered','inquiry');
        UPDATE nominations SET state='expired' WHERE state='accepted'
      `)
    }
    // The replacement group has different identities and a different clock.
    // Keep the source history in the sealed archive, never mix timing cohorts.
    if (tables.has('trial_claims')) {
      preserveTrialStop(db, tables, at)
      db.exec('DELETE FROM trial_claims')
    }
    if (tables.has('vnpt_timing')) db.exec('DELETE FROM vnpt_timing')
    if (tables.has('vnpt_invoices')) db.exec('DELETE FROM vnpt_invoices')
    if (tables.has('vnpt_evaluation')) db.exec('DELETE FROM vnpt_evaluation')
    if (tables.has('trial_releases')) db.exec('DELETE FROM trial_releases')
    if (tables.has('assessment_votes')) retireVotes(db, at)
    expireWork(db, id, name, at)
    db.prepare('UPDATE meta SET workspace_code=?').run(destination)
    db.prepare(
      "INSERT INTO auth_log(at,actor,action,target) VALUES(?,?,'restore','synthetic')",
    ).run(at, name)
    checkIntegrity(db)
    db.exec('COMMIT')
  } catch (error) {
    if (db.isTransaction) db.exec('ROLLBACK')
    throw error
  }
  db.exec('VACUUM')
  checkIntegrity(db)
}
