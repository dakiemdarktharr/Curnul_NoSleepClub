import { createHash, randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import type { Actor } from "../shared/work.js";
import { assertPublicText } from "../shared/privacy.js";
import {
  organization,
  organizations,
  pilotOrganization,
} from "./organization.js";

function binding(issuer: string, clientId: string, sub: string) {
  return createHash("sha256")
    .update(JSON.stringify(["curnul:staff:v1", issuer, clientId, sub]))
    .digest("hex");
}

function initialized(db: DatabaseSync) {
  return !!db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='federated_accounts'",
    )
    .get();
}

function lookup(db: DatabaseSync, uid: string) {
  if (!initialized(db)) return;
  return db
    .prepare("SELECT binding FROM federated_accounts WHERE uid=?")
    .get(uid);
}

export function isFederated(db: DatabaseSync, uid: string) {
  return !!lookup(db, uid);
}

export function staffBinding(db: DatabaseSync, uid: string) {
  const key = lookup(db, uid)?.binding;
  return typeof key === "string" ? key : undefined;
}

// Resolve both memberships from one current configuration. The session
// supplies the binding. An omitted destination is only a capability check.
export function switchIdentity(source: string, key: string, target?: string) {
  const configs = organizations();
  const origin = configs.find((c) => c.workspace === source);
  const member = origin?.staff.find(
    (staff) => binding(origin.issuer, origin.clientId, staff.sub) === key,
  );
  if (!member) return;
  for (const config of configs) {
    if (
      config.workspace === source ||
      (target !== undefined && config.workspace !== target)
    )
      continue;
    const staff = config.staff.find((entry) => entry.sub === member.sub);
    if (staff && binding(config.issuer, config.clientId, staff.sub) === key)
      return {
        workspace: config.workspace,
        binding: key,
        name: staff.name,
        role: staff.role,
      };
  }
}

function storedWorkspace(db: DatabaseSync) {
  const rows = db
    .prepare(
      "SELECT 1 FROM pragma_table_info('meta') WHERE name='workspace_code'",
    )
    .get()
    ? db.prepare("SELECT workspace_code FROM meta LIMIT 2").all()
    : [];
  const code = rows.length === 1 ? rows[0].workspace_code : undefined;
  return typeof code === "string" ? code : undefined;
}

function allowedBindings(db: DatabaseSync, workspace?: string) {
  const stored = storedWorkspace(db);
  if (!stored || (workspace !== undefined && workspace !== stored))
    return new Set<string>();
  const config = organization(stored);
  if (!config) return new Set<string>();
  return new Set(
    config.staff.map((staff) =>
      binding(config.issuer, config.clientId, staff.sub),
    ),
  );
}

function enabledStaff(db: DatabaseSync) {
  if (!initialized(db)) return [];
  return db
    .prepare(
      `SELECT f.uid,f.binding,a.role FROM federated_accounts f JOIN accounts a ON a.id=f.uid
       WHERE a.enabled=1 ORDER BY a.rowid`,
    )
    .all();
}

export function federatedIds(db: DatabaseSync): string[] {
  return enabledStaff(db).map((row) => String(row.uid));
}

// Only an authenticated owner locking the workspace can pin a legacy
// database. Never adopt bindings from an unidentified source.
export function pinLegacyWorkspace(db: DatabaseSync, workspace: string) {
  if (!/^[a-f0-9]{20}$/.test(workspace)) throw Error("INVALID_STATE");
  const columns = db
    .prepare("SELECT name FROM pragma_table_info('meta')")
    .all();
  if (!columns.length || columns.some((c) => c.name === "workspace_code"))
    return;
  if (
    db.prepare("SELECT 1 FROM meta LIMIT 2").all().length !== 1 ||
    (initialized(db) && db.prepare("SELECT 1 FROM federated_accounts").get())
  )
    return;
  db.exec("ALTER TABLE meta ADD COLUMN workspace_code TEXT");
  db.prepare("UPDATE meta SET workspace_code=?").run(workspace);
}

// undefined means this workspace has no configured policy. An empty list
// means the policy applies with no usable approver. Never match by name.
export function organizationApprovers(
  db: DatabaseSync,
  workspace?: string,
  required = false,
): string[] | undefined {
  if (!process.env.CURNUL_OIDC_CONFIG) return required ? [] : undefined;
  // Select policy by the authenticated scope. Legacy or inconsistent
  // metadata cannot be used to establish an approver's workspace binding.
  const stored = storedWorkspace(db);
  const code = workspace ?? stored;
  if (typeof code !== "string" || !/^[a-f0-9]{20}$/.test(code)) return [];
  const config = pilotOrganization(code);
  if (config === undefined) return required ? [] : undefined;
  if (config === null || stored !== code) return [];
  const designated = new Set(
    config.staff
      .filter(
        (staff) => staff.role === "member" && staff.pilotApprover === true,
      )
      .map((staff) => binding(config.issuer, config.clientId, staff.sub)),
  );
  return enabledStaff(db)
    .filter(
      (row) => row.role === "reviewer" && designated.has(String(row.binding)),
    )
    .map((row) => String(row.uid));
}

// Owner projection only. A member may hold a project-specific reviewer role,
// so check every enabled binding rather than filtering by workspace role.
export function federatedRoster(db: DatabaseSync, workspace: string) {
  const rows = enabledStaff(db);
  const allowed = rows.length
    ? allowedBindings(db, workspace)
    : new Set<string>();
  return {
    federatedIds: rows.map((row) => String(row.uid)),
    suspendedReviewerIds: rows
      .filter(
        (row) => row.role === "owner" || !allowed.has(String(row.binding)),
      )
      .map((row) => String(row.uid)),
  };
}

export function sessionAllowed(
  db: DatabaseSync,
  actor: Actor,
  workspace?: string,
) {
  const entry = lookup(db, actor.id);
  if (!entry) return true;
  if (!["member", "reviewer", "viewer"].includes(actor.role)) return false;
  return allowedBindings(db, workspace).has(String(entry.binding));
}

export function staffIdentity(
  issuer: string,
  clientId: string,
  sub: string,
  workspace?: string,
) {
  const config = organization(workspace);
  if (
    !config ||
    config.issuer !== issuer ||
    config.clientId !== clientId ||
    !sub ||
    typeof sub !== "string" ||
    !/^[a-f0-9]{20}$/.test(config.workspace)
  )
    throw Error("FORBIDDEN");
  const matches = config.staff.filter((staff) => staff.sub === sub);
  if (matches.length !== 1) throw Error("FORBIDDEN");
  const { name, role } = matches[0];
  if (role !== "member" && role !== "viewer") throw Error("FORBIDDEN");
  return {
    workspace: config.workspace,
    binding: binding(issuer, clientId, sub),
    name,
    role,
  };
}

export function requireAccountCapacity(db: DatabaseSync) {
  // The marker preserves the cost of a local removal after credential
  // scrubbing. Restored disabled identities have neither marker nor secrets.
  const retired = db
    .prepare(
      "SELECT 1 FROM sqlite_schema WHERE type='table' AND name='retired_accounts'",
    )
    .get()
    ? " OR id IN (SELECT uid FROM retired_accounts)"
    : "";
  if (
    Number(
      db
        .prepare(
          "SELECT COUNT(*) AS n FROM accounts WHERE enabled=1 OR secret<>'' OR salt<>''" +
            retired,
        )
        .get()!.n,
    ) >= 50
  )
    throw Error("CAPACITY");
}

// A binding is never reassigned. Disabled identities stay in the mapping and
// a missing account is an error, even when the configured alias has changed.
export function provisionStaff(
  db: DatabaseSync,
  identity: ReturnType<typeof staffIdentity>,
) {
  if (storedWorkspace(db) !== identity.workspace) throw Error("FORBIDDEN");
  db.exec(`CREATE TABLE IF NOT EXISTS federated_accounts (
    uid TEXT PRIMARY KEY REFERENCES accounts(id),binding TEXT UNIQUE NOT NULL
  ) STRICT`);
  const known = db
    .prepare(
      `SELECT f.uid,a.role,a.enabled FROM federated_accounts f
    LEFT JOIN accounts a ON a.id=f.uid WHERE f.binding=?`,
    )
    .get(identity.binding);
  if (known) {
    if (
      known.enabled !== 1 ||
      !["member", "reviewer", "viewer"].includes(String(known.role))
    )
      throw Error("FORBIDDEN");
    return { uid: String(known.uid), existing: true };
  }
  const name = identity.name.normalize("NFC").trim();
  if (
    name.length < 2 ||
    name.length > 50 ||
    /[\p{Cc}\p{Cf}\p{Cs}@]/u.test(name)
  )
    throw Error("INVALID_INPUT");
  assertPublicText(name);
  const normalized = name.toLowerCase();
  if (db.prepare("SELECT 1 FROM accounts WHERE normalized=?").get(normalized))
    throw Error("NAME_TAKEN");
  requireAccountCapacity(db);
  const id = randomBytes(12).toString("hex");
  // Random non-password material satisfies the legacy NOT NULL schema.
  db.prepare(
    "INSERT INTO accounts(id,name,normalized,role,salt,secret) VALUES(?,?,?,?,?,?)",
  ).run(
    id,
    name,
    normalized,
    identity.role,
    randomBytes(16).toString("hex"),
    randomBytes(64).toString("hex"),
  );
  db.prepare("INSERT INTO federated_accounts(uid,binding) VALUES(?,?)").run(
    id,
    identity.binding,
  );
  return { uid: id, existing: false };
}
