import { retireAccount, scrubRetiredAccounts } from "./retirement.js";
import {
  federatedRoster,
  isFederated,
  provisionStaff,
  requireAccountCapacity,
  sessionAllowed,
  staffBinding,
  staffIdentity,
  switchIdentity,
} from "./federation.js";
import {
  checkPublication,
  pilotDecision,
  pilotView,
  retirePilotReviewer,
  setPilot,
} from "./pilot.js";
import { assertPublicText } from "../shared/privacy.js";
import { fetchFeeds } from "./feeds.js";
import { readCosts, readCostHistory, saveCosts } from "./costs.js";
import { recognition } from "./recognition.js";
import { reopenPrivacy } from "./reopenPrivacy.js";
import { privacyCases, privacyTasks, ackPrivacy } from "./privacyCases.js";
import { revisionPrivacy } from "./revisionPrivacy.js";
import { reviewReport } from "./reviewReport.js";
import { projectAppeals } from "./appealSource.js";
import { projectSopQueue } from "./authority.js";
import {
  checkInbox,
  checkPull,
  compareFeedRows,
  importFeeds,
  latestFeedSync,
} from "./feedSync.js";
import { saveFeedReceipt } from "./feedReceipt.js";
import {
  beginTotp,
  clearPending,
  removeTotp,
  totpState,
  verifyTotp,
} from "./mfa.js";
import {
  checkRecoveryRevision,
  consumeRecovery,
  usesActiveCode,
  issueRecovery,
  recoveryState,
  revokeRecovery,
} from "./accountRecovery.js";
import { memberSessionGuards, sessions, revokeSession } from "./sessions.js";
import {
  cancelPairAuthority,
  cosign,
  declinePair,
  pairView,
} from "./pairedReview.js";
import { applySchedule, planPreview } from "./applySchedule.js";
import { planReviews } from "./planReviews.js";
import {
  availability,
  resetAvailability,
  setAvailability,
} from "./availability.js";
import { projects, mutateProject, removeFromProjects } from "./projects.js";
import { upgradeProjectScope } from "./projectPolicy.js";
import {
  assignReviewer,
  clearAssignments,
  setAmount,
  setDependency,
} from "./scope.js";
import { dependencyView, staleApprovals } from "./dependencies.js";
import { advanceAccess, memberAccess } from "./memberAccess.js";
import { issueStatus, checkStatus } from "./statusPass.js";
import {
  issuePortableReceipt,
  issueReceipt,
  issueStatusReceipt,
  signingRequired,
} from "./receipt.js";
import { invalidateVotes } from "./assessment.js";
import { review } from "./review.js";
import { trials, invalidateTrialClaims, trialStopped } from "./trials.js";
import { activity } from "./activity.js";
import { wallet } from "./wallet.js";
import { parseSample, type ImportStats } from "../shared/import.js";
import {
  nominate,
  nominations,
  reconcile,
  closeForCorrection,
  cancelPending,
} from "./nominations.js";
import { intake, inbox } from "./intake.js";
import {
  blockedHolds,
  reservations,
  replySlot,
  slotReplies,
  declinedSlots,
  reserve,
  cancelReservations,
  assignedSlots,
} from "./reservations.js";
import {
  clearSlotNotices,
  dismissSlotNotice,
  slotNotices,
  watchSlots,
} from "./slotNotices.js";
import { randomBytes, scrypt, timingSafeEqual, createHash } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { access, storageUsage } from "./storage.js";
import {
  initWork,
  reopenDependencies,
  snapshot,
  work,
  resetWorkspaceAccess,
} from "./work.js";
import { attachInvoice } from "./evaluationInvoice.js";
import { stopUnsafeEvaluation } from "./trials.js";
import {
  evaluationReport,
  evaluationConfig,
  reserveEvaluation,
  finishEvaluation,
} from "./evaluation.js";
import { analyzeVnptCase, analyzeVnptSample, vnptConfigured } from "./vnpt.js";
import type { Actor } from "../shared/work.js";
import type {
  ResponseData,
  SopRule,
  SopRules,
  WorkspaceData,
} from "../shared/session.js";

type Result = { body: ResponseData; cookie?: string; cookieExpires?: number };
const random = (n = 24) => randomBytes(n).toString("hex");
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const fail = (s: string): never => {
  throw new Error(s);
};
function membershipRole(value: unknown): string {
  if (value !== "member" && value !== "reviewer" && value !== "viewer")
    return fail("INVALID_INPUT");
  return value;
}
function memberTarget(db: DatabaseSync, id: unknown) {
  if (
    typeof id !== "string" ||
    !id ||
    id.length > 100 ||
    id.trim() !== id ||
    /[\p{Cc}\p{Cf}]/u.test(id)
  )
    return fail("INVALID_INPUT");
  const target = db
    .prepare(
      "SELECT id,name,role FROM accounts WHERE id=? AND enabled=1 AND role!='owner'",
    )
    .get(id) as Actor | undefined;
  if (!target) return fail("FORBIDDEN");
  return target;
}
function field(x: unknown) {
  if (
    typeof x !== "string" ||
    x.trim().length < 2 ||
    x.trim().length > 50 ||
    /[\x00-\x1f@]/.test(x)
  )
    return fail("INVALID_INPUT");
  return x.normalize("NFC").trim();
}
function validatePassword(pass: unknown): asserts pass is string {
  if (typeof pass !== "string" || pass.trim().length < 12 || pass.length > 128)
    fail("INVALID_INPUT");
}
function failedPassword(db: DatabaseSync, id: string, failures: number) {
  const count = failures + 1;
  db.prepare("UPDATE accounts SET failures=?, blockedUntil=? WHERE id=?").run(
    count % 5,
    count >= 5 ? Date.now() + 300000 : 0,
    id,
  );
}
function derive(pass: unknown, salt: string): Promise<Buffer> {
  validatePassword(pass);
  return new Promise((resolve, reject) =>
    scrypt(
      pass,
      salt,
      64,
      { N: 131072, r: 8, p: 1, maxmem: 180 * 1024 * 1024 },
      (err, key) => (err ? reject(err) : resolve(key)),
    ),
  );
}
async function replacePassword(
  db: DatabaseSync,
  uid: string,
  password: unknown,
) {
  const salt = random(16);
  const secret = await derive(password, salt);
  db.prepare(
    "UPDATE accounts SET salt=?,secret=?,failures=0,blockedUntil=0 WHERE id=?",
  ).run(salt, secret.toString("hex"), uid);
  db.prepare("DELETE FROM sessions WHERE uid=?").run(uid);
  clearPending(db, uid);
  revokeRecovery(db, uid);
}
function init(db: DatabaseSync, org: string, code: string) {
  db.exec(`CREATE TABLE meta (organization TEXT NOT NULL, workspace_code TEXT NOT NULL);
 CREATE TABLE accounts (id TEXT PRIMARY KEY, name TEXT NOT NULL, normalized TEXT UNIQUE, role TEXT NOT NULL, salt TEXT NOT NULL, secret TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, failures INTEGER DEFAULT 0, blockedUntil INTEGER DEFAULT 0);
 CREATE TABLE sessions (digest TEXT PRIMARY KEY, uid TEXT REFERENCES accounts(id), expiry INTEGER NOT NULL);
 CREATE TABLE invites (digest TEXT PRIMARY KEY, role TEXT NOT NULL, expiry INTEGER NOT NULL);
 CREATE TABLE auth_log (at TEXT,actor TEXT,action TEXT,target TEXT);`);
  db.prepare("INSERT INTO meta VALUES (?,?)").run(org, code);
  initWork(db);
}
function log(db: DatabaseSync, actor: string, action: string, target: string) {
  const result = db
    .prepare("INSERT INTO auth_log VALUES (?,?,?,?)")
    .run(new Date().toISOString(), actor, action, target);
  return Number(result.lastInsertRowid);
}
export const lifetime = 12 * 60 * 60;
function allowedAI(code: string) {
  return vnptConfigured() && process.env.VNPT_WORKSPACE_CODE === code;
}
function newSession(
  db: DatabaseSync,
  code: string,
  uid: string,
  deadline = Infinity,
) {
  const sid = code + "." + random();
  const now = Date.now();
  const expiry = Math.min(now + lifetime * 1000, deadline);
  if (expiry <= now) fail("UNAUTHORIZED");
  db.prepare("DELETE FROM sessions WHERE expiry<=?").run(now);
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(hash(sid), uid, expiry);
  return sid;
}

// Only the verified identity-provider callback calls this entry point.
// Never accept these identity claims through execute() or request payloads.
export async function federatedLogin(
  issuer: string,
  clientId: string,
  sub: string,
  dir?: string,
  selectedWorkspace?: string,
): Promise<string> {
  const { workspace } = staffIdentity(issuer, clientId, sub, selectedWorkspace);
  let existing = false;
  return access(
    workspace,
    false,
    async (db) => {
      const pinned = staffIdentity(issuer, clientId, sub, selectedWorkspace);
      if (pinned.workspace !== workspace) throw Error("FORBIDDEN");
      const account = provisionStaff(db, pinned);
      existing = account.existing;
      const sid = newSession(db, workspace, account.uid);
      log(db, "staff", "federatedLogin", "");
      return sid;
    },
    dir,
    () => (existing ? "session" : false),
  ).catch((error) => {
    if (error instanceof Error && error.message === "INVALID_LOGIN")
      throw Error("FORBIDDEN");
    throw error;
  });
}
function storedSession(db: DatabaseSync, cookie: string, now: number) {
  return db
    .prepare(
      "SELECT a.id,a.name,a.role FROM accounts a JOIN sessions s ON s.uid=a.id WHERE s.digest=? AND s.expiry>? AND a.enabled=1",
    )
    .get(hash(cookie), now) as Actor | undefined;
}
function sessionActor(db: DatabaseSync, cookie: string, now: number) {
  const actor = storedSession(db, cookie, now);
  if (actor && !sessionAllowed(db, actor, cookie.slice(0, 20))) return;
  return actor;
}
function checkBinding(
  user: Actor,
  cookie: string,
  input: Record<string, unknown>,
) {
  if (
    input.actorId !== user.id ||
    input.sessionTag !== hash("tag:" + cookie).slice(0, 24)
  )
    fail("UNAUTHORIZED");
}
function repairSchedule(db: DatabaseSync) {
  const finish = watchSlots(db);
  const reopened = reopenDependencies(db);
  return finish() || reopened;
}
function simulationRules(input: Record<string, unknown>): SopRules {
  const fields = ["action", "actorId", "sessionTag", "before", "after"];
  if (
    Object.keys(input).length !== fields.length ||
    !fields.every((k) => Object.hasOwn(input, k))
  )
    return fail("INVALID_INPUT");
  function rule(raw: unknown): SopRule {
    if (
      !raw ||
      typeof raw !== "object" ||
      Array.isArray(raw) ||
      Object.keys(raw).length !== 2 ||
      !Object.hasOwn(raw, "op") ||
      !Object.hasOwn(raw, "value")
    )
      return fail("INVALID_INPUT");
    const { op, value } = raw as Record<string, unknown>;
    if (
      (op !== "≥" && op !== ">") ||
      typeof value !== "number" ||
      !Number.isSafeInteger(value) ||
      value <= 0
    )
      return fail("INVALID_INPUT");
    return { op, value };
  }
  return { before: rule(input.before), after: rule(input.after) };
}
function view(
  db: DatabaseSync,
  actor: Actor,
  code: string,
  sid: string,
  rules?: SopRules,
): WorkspaceData {
  const admin = actor.role === "owner";
  const roster = admin ? federatedRoster(db, code) : undefined;
  const visible = snapshot(db, actor);
  projectAppeals(db, actor, visible.items);
  const feedSync = latestFeedSync(db, actor);
  const feedComparison = feedSync?.rows
    ? compareFeedRows(db, actor, feedSync.rows)
    : undefined;
  const federated = !admin && staffBinding(db, actor.id);
  const data: WorkspaceData = {
    sessionTag: hash("tag:" + sid).slice(0, 24),
    sessions: sessions(db, actor.id, hash(sid)),
    ...pilotView(db, actor, code),
    ...(roster
      ? { ...roster, storage: storageUsage(db) }
      : federated
        ? {
            federated: true,
            ...(switchIdentity(code, federated) && {
              canSwitchWorkspace: true as const,
            }),
          }
        : {}),
    ...(feedSync ? { feedSync } : {}),
    ...(feedComparison && { feedComparison }),
    ...totpState(db, actor.id, hash("totp-session:" + sid)),
    ...(!federated && recoveryState(db, actor.id)),
    ...(admin
      ? {
          activeInviteCount: Number(
            db
              .prepare("SELECT count(*) AS n FROM invites WHERE expiry>?")
              .get(Date.now())!.n,
          ),
        }
      : {}),
    code,
    organization: String(
      db.prepare("SELECT organization FROM meta").get()!.organization,
    ),
    actor,
    projects: projects(db, actor),
    inbox: admin ? inbox(db, actor) : null,
    nominations: nominations(db, actor),
    slots: admin ? reservations(db, actor) : [],
    ...(roster && {
      declinedSlots: declinedSlots(
        db,
        actor,
        visible.items,
        roster.suspendedReviewerIds,
      ),
    }),
    slotReplies: slotReplies(
      db,
      actor,
      visible.items,
      roster?.suspendedReviewerIds,
    ),
    availability: availability(db, actor),
    members: admin
      ? (db
          .prepare(
            "SELECT id,name,role FROM accounts WHERE enabled=1 ORDER BY rowid",
          )
          .all() as unknown as Actor[])
      : [],
    audit: admin
      ? (db
          .prepare("SELECT * FROM auth_log ORDER BY rowid DESC LIMIT 40")
          .all() as unknown as WorkspaceData["audit"])
      : [],
    signing: signingRequired(),
    vnptReady: admin && allowedAI(code),
    assignedSlots: assignedSlots(db, actor, visible.items),
    ...slotNotices(db, actor),
    ...pairView(db, actor),
    ...dependencyView(db, actor, visible.items),
    ...visible,
  };
  if (actor.role === "member" || actor.role === "reviewer") {
    const tasks = privacyTasks(db, actor, visible.items, sid);
    if (tasks.length) data.privacyTasks = tasks;
  }
  if (admin) {
    projectSopQueue(db, data, rules);
    Object.assign(data, memberAccess(db, data));
    data.memberSessionGuards = memberSessionGuards(db, code, sid);
    if (rules && data.sopPlan)
      data.sopPlan.preview = planPreview(db, data, sid);
  } else {
    // Project revisions also change when another reviewer's private limit changes.
    for (const project of data.projects) delete project.revision;
  }
  return data;
}
async function switchWorkspace(
  input: Record<string, unknown>,
  source: string,
  cookie: string,
  dir?: string,
): Promise<Result> {
  const fields = ["action", "actorId", "sessionTag", "workspace"];
  const target = input.workspace;
  if (
    Object.keys(input).length !== fields.length ||
    !fields.every((key) => Object.hasOwn(input, key)) ||
    typeof target !== "string" ||
    !/^[a-f0-9]{20}$/.test(target) ||
    target === source
  )
    return fail("INVALID_INPUT");

  // Finish the source write before taking the destination lock. Never
  // restore the consumed session, even if provisioning or publication fails.
  const retry = { serverOnlySince: performance.now() };
  const { key, expiry } = await access(
    source,
    false,
    async (db) => {
      const actor = sessionActor(db, cookie, Date.now());
      if (!actor) return fail("UNAUTHORIZED");
      checkBinding(actor, cookie, input);
      const key = staffBinding(db, actor.id);
      if (!key || !switchIdentity(source, key, target))
        return fail("FORBIDDEN");
      const row = db
        .prepare(
          "DELETE FROM sessions WHERE digest=? AND uid=? AND expiry>? RETURNING expiry",
        )
        .get(hash(cookie), actor.id, Date.now());
      if (
        !row ||
        typeof row.expiry !== "number" ||
        !Number.isSafeInteger(row.expiry)
      )
        return fail("UNAUTHORIZED");
      log(db, "staff", "switchWorkspaceOut", "");
      return { key, expiry: row.expiry };
    },
    dir,
    true,
    retry,
  ).catch((error) => {
    if (error instanceof Error && error.message === "INVALID_LOGIN")
      return fail("UNAUTHORIZED");
    throw error;
  });

  let existing = false;
  return access<Result>(
    target,
    false,
    async (db) => {
      const identity = switchIdentity(source, key, target);
      if (!identity || expiry <= Date.now()) return fail("FORBIDDEN");
      const account = provisionStaff(db, identity);
      existing = account.existing;
      const sid = newSession(db, target, account.uid, expiry);
      const actor = sessionActor(db, sid, Date.now());
      if (!actor) return fail("FORBIDDEN");
      log(db, "staff", "switchWorkspaceIn", "");
      repairSchedule(db);
      const workspace = view(db, actor, target, sid);
      const current = workspace.sessions.find((s) => s.current);
      if (!current || current.expires <= Date.now()) return fail("FORBIDDEN");
      return {
        body: { ok: true, workspace },
        cookie: sid,
        cookieExpires: current.expires,
      };
    },
    dir,
    () => (existing ? "session" : false),
    retry,
  ).catch(() => fail("FORBIDDEN"));
}

export async function execute(
  input: Record<string, unknown>,
  cookie = "",
  dir?: string,
): Promise<Result> {
  const a = input.action;
  const isAuth =
    a === "register" || a === "login" || a === "join" || a === "recover";
  if (typeof a !== "string") return fail("INVALID_INPUT");
  const token = a === "join" ? String(input.invite ?? "").trim() : cookie;
  const [scope, secret, extra] = token.split(".");
  if (
    !isAuth &&
    (!/^[a-f0-9]{20}$/.test(scope) ||
      !/^[a-f0-9]{48}$/.test(secret) ||
      extra !== undefined)
  ) {
    if (a === "state" || a === "logout")
      return { body: { ok: true, workspace: null } };
    return fail("UNAUTHORIZED");
  }
  if (a === "switchWorkspace")
    return switchWorkspace(input, scope, cookie, dir);
  if (a === "recover") {
    validatePassword(input.newPassword);
    if (typeof input.code !== "string") fail("INVALID_RECOVERY");
  }
  const code =
    a === "register"
      ? random(10)
      : a === "login" || a === "recover"
        ? String(input.code ?? "")
            .trim()
            .toLowerCase()
        : scope;
  if (!/^[a-f0-9]{20}$/.test(code))
    return fail(
      a === "recover"
        ? "INVALID_RECOVERY"
        : a === "join"
          ? "INVALID_INVITE"
          : "INVALID_LOGIN",
    );
  let fetched: Awaited<ReturnType<typeof fetchFeeds>> | undefined;
  if (a === "pullFeeds") {
    const release = await access(
      code,
      false,
      async (db) => {
        const actor = sessionActor(db, cookie, Date.now());
        if (!actor) return fail("UNAUTHORIZED");
        checkBinding(actor, cookie, input);
        return checkPull(db, actor, input);
      },
      dir,
    ).catch((error) => {
      if (error instanceof Error && error.message === "INVALID_LOGIN")
        fail("UNAUTHORIZED");
      throw error;
    });
    // The workspace queue and connection are released while the provider runs.
    fetched = await fetchFeeds(release);
  }
  const mayEvaluate = () =>
    allowedAI(code) && process.env.VNPT_EVALUATION_ENABLED === "true";
  let ticket: ReturnType<typeof reserveEvaluation> | undefined;
  let demotion = false;
  let repairOnly = false;
  const result = await access<Result>(
    code,
    a === "register",
    async (db) => {
      const now = Date.now();
      if (a === "recover") {
        const account = consumeRecovery(db, input.name, input.recoveryCode);
        if (isFederated(db, account.id)) fail("INVALID_RECOVERY");
        // Only a valid one-use code permits a comparison. Return the same
        // refusal for either reused secret and roll back the pending deletion.
        const newPassword = input.newPassword as string;
        const candidate = await derive(newPassword, account.salt);
        if (
          timingSafeEqual(candidate, account.secret) ||
          newPassword.trim().toLowerCase() === account.code
        )
          fail("INVALID_RECOVERY");
        await replacePassword(db, account.id, newPassword);
        clearSlotNotices(db, account.id);
        log(db, account.name, a, "");
        return { body: { ok: true, workspace: null } };
      }
      if (isAuth) {
        const name = field(input.name),
          normalized = name.toLowerCase();
        if (
          a !== "login" &&
          (name.length > 50 ||
            name.length < 2 ||
            /[\p{Cc}\p{Cf}\p{Cs}]/u.test(name))
        )
          fail("INVALID_INPUT");
        if (a !== "login") assertPublicText(name);
        if (a === "register") {
          const organization = field(input.organization);
          assertPublicText(organization);
          init(db, organization, code);
        }
        let actor: Actor;
        if (a === "login") {
          const candidate = db
            .prepare("SELECT * FROM accounts WHERE normalized=? AND enabled=1")
            .get(normalized);
          const user =
            candidate && !isFederated(db, String(candidate.id))
              ? candidate
              : undefined;
          if (user && Number(user.blockedUntil) > now) fail("RATE_LIMITED");
          const key = await derive(
            input.password,
            String(user?.salt ?? random(16)),
          );
          if (
            !user ||
            !timingSafeEqual(key, Buffer.from(String(user.secret), "hex"))
          ) {
            if (user)
              failedPassword(db, String(user.id), Number(user.failures));
            return { body: { ok: false, error: "INVALID_LOGIN" } };
          }
          const proof = verifyTotp(db, code, String(user.id), "login", input);
          if (!proof) {
            failedPassword(db, String(user.id), Number(user.failures));
            return { body: { ok: false, error: "INVALID_LOGIN" } };
          }
          if (proof === "disabled") {
            db.prepare("DELETE FROM sessions WHERE uid=?").run(user.id);
            log(db, String(user.name), "disableTotp", "");
          }
          actor = {
            id: String(user.id),
            name: String(user.name),
            role: user.role as Actor["role"],
          };
          db.prepare(
            "UPDATE accounts SET failures=0,blockedUntil=0 WHERE id=?",
          ).run(actor.id);
        } else {
          let role: Actor["role"] = "owner";
          if (a === "join") {
            const invitation = db
              .prepare(
                "DELETE FROM invites WHERE digest=? AND expiry>? RETURNING role",
              )
              .get(hash(token), now);
            if (!invitation) return fail("INVALID_INVITE");
            role = invitation.role as Actor["role"];
          }
          if (
            db
              .prepare("SELECT 1 FROM accounts WHERE normalized=?")
              .get(normalized)
          )
            fail("NAME_TAKEN");
          requireAccountCapacity(db);
          const salt = random(16),
            digest = await derive(input.password, salt);
          actor = { id: random(12), name, role };
          db.prepare(
            "INSERT INTO accounts(id,name,normalized,role,salt,secret) VALUES(?,?,?,?,?,?)",
          ).run(actor.id, name, normalized, role, salt, digest.toString("hex"));
        }
        const sid = newSession(db, code, actor.id);
        log(db, actor.name, a, actor.role);
        repairSchedule(db);
        return {
          body: { ok: true, workspace: view(db, actor, code, sid) },
          cookie: sid,
        };
      }
      // Logout can only destroy the exact bound session, even when a
      // provider configuration change has suspended all other access.
      if (a === "logout") {
        const stored = storedSession(db, cookie, now);
        if (!stored) return { body: { ok: true, workspace: null } };
        checkBinding(stored, cookie, input);
        db.prepare("DELETE FROM sessions WHERE digest=? AND uid=?").run(
          hash(cookie),
          stored.id,
        );
        log(db, isFederated(db, stored.id) ? "staff" : stored.name, a, "");
        return { body: { ok: true, workspace: null }, cookie: "" };
      }
      const user = sessionActor(db, cookie, now);
      if (!user) {
        if (a === "state")
          return { body: { ok: true, workspace: null }, cookie: "" };
        return fail("UNAUTHORIZED");
      }
      if (a !== "state") checkBinding(user, cookie, input);
      if (a === "ackPrivacy") {
        if (user.role !== "member" && user.role !== "reviewer")
          return fail("FORBIDDEN");
        if (staleApprovals(db).size || blockedHolds(db).length)
          return fail("STALE_VERSION");
        ackPrivacy(db, user, snapshot(db, user).items, input, cookie);
        log(
          db,
          isFederated(db, user.id) ? "staff" : user.name,
          a,
          "acknowledged",
        );
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (a === "privacyCases" || a === "triagePrivacy") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        if (staleApprovals(db).size || blockedHolds(db).length)
          return fail("STALE_VERSION");
        const result = privacyCases(
          db,
          user,
          snapshot(db, user).items,
          input,
          cookie,
        );
        if (a === "triagePrivacy") log(db, user.name, a, String(input.status));
        const workspace = view(db, user, code, cookie);
        workspace.revisionPrivacy = result.report;
        workspace.privacyCases = result.cases;
        return { body: { ok: true, workspace } };
      }
      if (a === "revisionPrivacy") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        if (
          Object.keys(input).some(
            (key) => !["action", "actorId", "sessionTag"].includes(key),
          )
        )
          return fail("INVALID_INPUT");
        // Preserve the stored evidence until the ordinary state refresh repairs it.
        if (staleApprovals(db).size || blockedHolds(db).length)
          return fail("STALE_VERSION");
        const workspace = view(db, user, code, cookie);
        workspace.revisionPrivacy = revisionPrivacy(db, user, workspace.items);
        return { body: { ok: true, workspace } };
      }
      if (a === "simulateSop") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        const rules = simulationRules(input);
        // Simulations never write. Refresh through state if a legacy snapshot
        // first needs a dependency repair to make its bookings trustworthy.
        if (staleApprovals(db).size || blockedHolds(db).length)
          return fail("STALE_VERSION");
        return {
          body: { ok: true, workspace: view(db, user, code, cookie, rules) },
        };
      }
      // Reconcile older approvals before any authenticated projection, status
      // check or export. Clean workspaces remain read-only on state requests.
      const repaired = repairSchedule(db);
      // Only these authenticated reads have no other writes. A command that
      // also repairs old approvals must still fit its own storage budget.
      repairOnly = repaired && (a === "state" || a === "checkStatus");
      if (a === "state")
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      if (a === "dismissSlotNotice") {
        dismissSlotNotice(db, user, input);
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (a === "issueStatus" || a === "checkStatus") {
        const fields =
          a === "issueStatus"
            ? ["id", "version", "revision", "pilotRevision"]
            : ["token"];
        const allowed = new Set(["action", "actorId", "sessionTag", ...fields]);
        if (Object.keys(input).some((k) => !allowed.has(k)))
          return fail("INVALID_INPUT");
        if (a === "checkStatus") {
          const status = checkStatus(db, user, input.token);
          const checkedAt = Date.now();
          return {
            body: {
              ok: true,
              workspace: null,
              statusCheck:
                status && status.expires > checkedAt
                  ? { ...status, checkedAt }
                  : null,
            },
          };
        }
        if (!signingRequired()) return fail("UNAVAILABLE");
        const issued = issueStatus(db, user, input);
        const wallet = issueStatusReceipt(
          issued.credential,
          issued.token,
          issued.expires,
        );
        return {
          body: { ok: true, workspace: view(db, user, code, cookie), wallet },
        };
      }
      if (a === "costs" || a === "saveCosts") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        if (a === "saveCosts") {
          const previous = readCosts(db, user);
          const saved = saveCosts(db, user, input);
          if (saved.revision !== previous?.revision)
            log(db, user.name, a, String(saved.revision));
        }
        const workspace = view(db, user, code, cookie);
        workspace.costHistory = readCostHistory(db, user);
        return { body: { ok: true, workspace } };
      }
      if (a === "reviewReport") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        const workspace = view(db, user, code, cookie);
        workspace.reviewReport = reviewReport(db, user);
        workspace.recognition = recognition(db, user);
        return { body: { ok: true, workspace } };
      }
      if (a === "setPilot" || a === "pilotDecision") {
        const change =
          a === "setPilot"
            ? setPilot(db, user, input, code)
            : pilotDecision(db, user, input, code);
        if (change) log(db, user.name, a, JSON.stringify(change));
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      checkPublication(db, a, input.pilotRevision);
      if (
        [
          "trialState",
          "evaluateCase",
          "saveEvaluationInvoice",
          "releaseTrials",
          "stopTrials",
          "startTrial",
          "submitTrial",
          "takeTrial",
        ].includes(a)
      ) {
        if (user.role !== "owner" && user.role !== "reviewer")
          return fail("FORBIDDEN");
        const evaluationWrite =
          a === "evaluateCase" || a === "saveEvaluationInvoice";
        if (evaluationWrite) {
          if (user.role !== "owner") return fail("FORBIDDEN");
          if (!mayEvaluate()) return fail("NOT_CONFIGURED");
        }
        const assessment = review(db, user, { action: "assessment" });
        if (!assessment.locked) return fail("INVALID_STATE");
        const writes = () => db.prepare("SELECT total_changes() AS n").get()!.n;
        const before = writes();
        const trial = trials(
          db,
          user,
          evaluationWrite ? { action: "trialState" } : input,
        );
        if (a === "evaluateCase") {
          if (trial.stopped || !trial.scores.length)
            return fail("INVALID_STATE");
          ticket = reserveEvaluation(db, trial, input, now);
          log(db, user.name, "analyze", "evaluation");
        } else if (
          user.role === "owner" &&
          !trial.stopped &&
          trial.scores.length &&
          mayEvaluate()
        ) {
          Object.assign(trial, evaluationReport(db, trial, now));
          if (attachInvoice(db, trial, input, now))
            log(
              db,
              user.name,
              "saveEvaluationInvoice",
              String(trial.evaluation!.invoice!.revision),
            );
        } else if (a === "saveEvaluationInvoice") {
          return fail("INVALID_STATE");
        }
        if (writes() !== before) {
          if (trial.stopped)
            log(
              db,
              trial.stopped.reason === "unsafe" ? "system" : user.name,
              "stopTrials",
              JSON.stringify({ ...trial.stopped, completed: trial.completed }),
            );
          else if (a === "releaseTrials")
            log(
              db,
              user.name,
              a,
              JSON.stringify({
                releasedAt: trial.releasedAt,
                total: trial.total,
              }),
            );
        }

        if (trial.stopped) {
          assessment.cases = [];
          delete assessment.scores;
          if (user.role !== "owner") trial.stopped = { at: trial.stopped.at };
        }
        const workspace = view(db, user, code, cookie);
        workspace.assessment = assessment;
        workspace.trial = trial;
        return { body: { ok: true, workspace } };
      }
      if (["assessment", "labelCase", "resolveCase", "lockCases"].includes(a)) {
        if (user.role !== "owner" && user.role !== "reviewer")
          return fail("FORBIDDEN");
        const report = review(db, user, input);
        if (report.locked && trialStopped(db)) {
          report.cases = [];
          delete report.scores;
        }
        if (a === "lockCases") log(db, user.name, "lockCases", "synthetic");
        const workspace = view(db, user, code, cookie);
        workspace.assessment = report;
        return { body: { ok: true, workspace } };
      }
      if (a === "profile" || a === "wallet") {
        if (user.role === "viewer") return fail("FORBIDDEN");
        if (
          a === "wallet" &&
          input.portable !== undefined &&
          typeof input.portable !== "boolean"
        )
          return fail("INVALID_INPUT");
        const issue =
          input.portable === true ? issuePortableReceipt : issueReceipt;
        const bundle =
          a === "wallet"
            ? issue(wallet(db, user, input.selection, input.pilotRevision))
            : undefined;
        const workspace = view(db, user, code, cookie);
        workspace.activity = activity(db, user);
        return { body: { ok: true, workspace, wallet: bundle } };
      }
      if (a === "revokeInvites") {
        if (user.role !== "owner") fail("FORBIDDEN");
        db.prepare("DELETE FROM invites WHERE expiry<=?").run(now);
        const removed = db.prepare("DELETE FROM invites").run().changes;
        const usage = storageUsage(db);
        if (removed || usage.bytes < usage.ordinaryLimit)
          log(db, user.name, a, String(removed));
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (a === "revokeMemberSessions") {
        if (user.role !== "owner") return fail("FORBIDDEN");
        const allowed = [
          "action",
          "actorId",
          "sessionTag",
          "id",
          "expectedRole",
          "expectedSessions",
        ];
        if (Object.keys(input).some((key) => !allowed.includes(key)))
          return fail("INVALID_INPUT");
        const { expectedRole, expectedSessions } = input;
        const target = memberTarget(db, input.id);
        if (expectedRole === undefined || expectedSessions === undefined)
          return fail("STALE_VERSION");
        if (
          typeof expectedSessions !== "string" ||
          !/^[a-f0-9]{64}$/.test(expectedSessions)
        )
          return fail("INVALID_INPUT");
        const asOf = Date.now();
        if (
          membershipRole(expectedRole) !== target.role ||
          memberSessionGuards(db, code, cookie, asOf)[target.id] !== expectedSessions
        )
          return fail("STALE_VERSION");
        const removed = db
          .prepare("DELETE FROM sessions WHERE uid=? AND expiry>?")
          .run(target.id, asOf);
        // Expired rows must not revive on clock rollback or count as sign-outs.
        db.prepare("DELETE FROM sessions WHERE uid=?").run(target.id);
        clearPending(db, target.id);
        if (removed.changes) log(db, user.name, a, target.id);
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (a === "revokeSession" || a === "revokeOthers") {
        let removed = true;
        if (a === "revokeSession")
          revokeSession(db, user.id, hash(cookie), input.id);
        else
          removed = !!db
            .prepare("DELETE FROM sessions WHERE uid=? AND digest<>?")
            .run(user.id, hash(cookie)).changes;
        const usage = storageUsage(db);
        if (removed || usage.bytes < usage.ordinaryLimit)
          log(db, user.name, a, "");
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (
        [
          "issueRecovery",
          "revokeRecovery",
          "changePassword",
          "beginTotp",
          "confirmTotp",
          "disableTotp",
        ].includes(a) &&
        isFederated(db, user.id)
      )
        fail("FORBIDDEN");
      if (a === "revokeRecovery") {
        if (totpState(db, user.id).totpEnabled) fail("INVALID_STATE");
        checkRecoveryRevision(db, user.id, input.expectedRecovery);
        clearPending(db, user.id);
        revokeRecovery(db, user.id);
        log(db, user.name, a, "");
        return { body: { ok: true, workspace: view(db, user, code, cookie) } };
      }
      if (
        a === "changePassword" ||
        a === "issueRecovery" ||
        a === "beginTotp" ||
        a === "confirmTotp" ||
        a === "disableTotp"
      ) {
        const account = db
          .prepare(
            "SELECT salt,secret,failures,blockedUntil FROM accounts WHERE id=? AND enabled=1",
          )
          .get(user.id)!;
        if (Number(account.blockedUntil) > now) fail("RATE_LIMITED");
        const { currentPassword, newPassword } = input;
        const denied = (): Result => {
          // A normal response commits the shared failure count.
          failedPassword(db, user.id, Number(account.failures));
          return { body: { ok: false, error: "INVALID_LOGIN" } };
        };
        if (a !== "confirmTotp") {
          validatePassword(currentPassword);
          if (a === "changePassword") {
            validatePassword(newPassword);
            if (Buffer.from(currentPassword).equals(Buffer.from(newPassword)))
              fail("INVALID_INPUT");
          }
          const key = await derive(currentPassword, String(account.salt));
          if (!timingSafeEqual(key, Buffer.from(String(account.secret), "hex")))
            return denied();
        }
        const session = hash("totp-session:" + cookie);
        if (a === "beginTotp") {
          const totpSecret = beginTotp(db, code, user.id, session);
          db.prepare(
            "UPDATE accounts SET failures=0,blockedUntil=0 WHERE id=?",
          ).run(user.id);
          log(db, user.name, a, "");
          return {
            body: {
              ok: true,
              workspace: view(db, user, code, cookie),
              totpSecret,
            },
          };
        }
        const mode = a === "confirmTotp" || a === "disableTotp" ? a : "stepUp";
        if (!verifyTotp(db, code, user.id, mode, input, session))
          return denied();
        if (a === "confirmTotp" || a === "disableTotp") {
          db.prepare("DELETE FROM sessions WHERE uid=? AND digest<>?").run(
            user.id,
            hash(cookie),
          );
          db.prepare(
            "UPDATE accounts SET failures=0,blockedUntil=0 WHERE id=?",
          ).run(user.id);
          log(db, user.name, a, "");
          return {
            body: { ok: true, workspace: view(db, user, code, cookie) },
          };
        }
        if (a === "issueRecovery") {
          checkRecoveryRevision(db, user.id, input.expectedRecovery);
          clearPending(db, user.id);
          const recoveryCode = issueRecovery(db, user.id);
          db.prepare(
            "UPDATE accounts SET failures=0,blockedUntil=0 WHERE id=?",
          ).run(user.id);
          log(db, user.name, a, "");
          return {
            body: {
              ok: true,
              workspace: view(db, user, code, cookie),
              recoveryCode,
            },
          };
        }
        if (usesActiveCode(db, user.id, newPassword as string))
          fail("INVALID_INPUT");
        await replacePassword(db, user.id, newPassword);
        log(db, user.name, a, "");
        return { body: { ok: true, workspace: null }, cookie: "" };
      }
      const finishSlots = watchSlots(db);
      let selfResolvedItem: { item: string; reviewer: string } | undefined;
      let invite: string | undefined, credential;
      let stats: ImportStats | undefined;
      if (a === "pullFeeds") {
        const release = checkPull(db, user, input);
        if (!fetched) return fail("PROVIDER_ERROR");
        const { summary, rows } = importFeeds(db, user, fetched, release);
        const logId = log(
          db,
          user.name,
          a,
          JSON.stringify({ release, ...summary }),
        );
        saveFeedReceipt(db, logId, release, summary, rows);
      } else if (
        [
          "nominate",
          "acceptNomination",
          "declineNomination",
          "inquireNomination",
          "cancelNomination",
        ].includes(a)
      ) {
        nominate(db, user, input);
      } else if (
        a === "import" ||
        a === "sync" ||
        a === "link" ||
        a === "unlink"
      ) {
        if (user.role !== "owner") fail("FORBIDDEN");
        const batch = a === "import" ? parseSample(input.batch) : null;
        if (batch?.rows.some((row) => row.withdrawn))
          checkInbox(db, user, input);
        const command = batch ? { action: a, ...batch } : input;
        stats = intake(db, user, command) || undefined;
        if (a !== "link") reconcile(db, user);
        log(
          db,
          user.name,
          a,
          a === "sync" || a === "import"
            ? String(command.source)
            : String(input.ticket) + " / " + String(input.sop),
        );
      } else if (
        a === "createProject" ||
        a === "setProjectMember" ||
        a === "setProjectRole"
      ) {
        if (user.role !== "owner") fail("FORBIDDEN");
        if (a === "createProject") upgradeProjectScope(db);
        if (a === "setProjectRole") {
          const previous = projects(db, user).find(
            (p) => p.id === input.projectId,
          )?.memberRoles?.[String(input.uid)];
          demotion =
            (previous === "reviewer" && input.role === "member") ||
            ((previous === "reviewer" || previous === "member") &&
              input.role === "viewer");
        }
        const id = mutateProject(db, user, input);
        log(
          db,
          user.name,
          a === "createProject"
            ? a
            : a === "setProjectRole"
              ? "projectRole_" + String(input.role)
              : input.enabled
                ? "projectAdd_" +
                  String(
                    projects(db, user).find((p) => p.id === id)?.memberRoles?.[
                      String(input.uid)
                    ],
                  )
                : "projectRemove",
          a === "createProject" ? id : id + " / " + String(input.uid),
        );
      } else if (a === "setAuthority") {
        mutateProject(db, user, input, (grant) => {
          const { projectId, revision, recheck } = input;
          cancelPairAuthority(db, String(projectId), grant.uid, grant.role);
          log(
            db,
            user.name,
            a,
            JSON.stringify({
              projectId,
              revision,
              ...grant,
              ...(recheck === true && { recheck }),
            }),
          );
        });
      } else if (a === "setDependency") {
        setDependency(db, user, input);
        const { id, version, revision, requires, enabled } = input;
        log(
          db,
          user.name,
          a,
          JSON.stringify({ id, version, revision, requires, enabled }),
        );
      } else if (a === "setAmount") {
        setAmount(db, user, input);
        const { id, version, revision, amount } = input;
        log(
          db,
          user.name,
          a,
          JSON.stringify({ id, version, revision, amount }),
        );
      } else if (a === "assignReviewer") {
        assignReviewer(db, user, input);
        log(
          db,
          user.name,
          input.reviewer ? "assignReviewer" : "clearReviewer",
          input.reviewer
            ? String(input.id) + " → " + String(input.reviewer)
            : String(input.id),
        );
      } else if (a === "replySlot") {
        replySlot(db, user, input);
        if (input.response === "declined")
          selfResolvedItem = { item: String(input.id), reviewer: user.id };
        log(
          db,
          user.name,
          a,
          JSON.stringify({ id: input.id, response: input.response }),
        );
      } else if (a === "setAvailability") {
        const revision = setAvailability(db, user, input);
        log(
          db,
          user.name,
          a,
          JSON.stringify({ revision, manual: input.manual === true }),
        );
      } else if (a === "cosign") {
        cosign(db, user, input);
        log(db, user.name, a, String(input.id));
      } else if (a === "declinePair") {
        declinePair(db, user, input);
        selfResolvedItem = { item: String(input.id), reviewer: user.id };
        log(db, "reviewer", a, String(input.id));
      } else if (
        a === "reserve" ||
        a === "release" ||
        a === "planReviews" ||
        a === "applySop"
      ) {
        if (user.role !== "owner") fail("FORBIDDEN");
        db.exec("SAVEPOINT booking");
        try {
          if (a === "applySop") {
            const { scenario, preview, ...rest } = input;
            if (
              (scenario !== "before" && scenario !== "after") ||
              typeof preview !== "string" ||
              !/^[a-f0-9]{64}$/.test(preview)
            )
              return fail("INVALID_INPUT");
            const current = view(db, user, code, cookie, simulationRules(rest));
            const edits = applySchedule(db, current, scenario, preview);
            for (const row of edits)
              log(db, user.name, "sopBooking", JSON.stringify(row));
            log(
              db,
              user.name,
              a,
              JSON.stringify({
                scenario,
                rules: current.sopPlan!.rules,
                count: edits.length,
              }),
            );
          } else if (a === "planReviews") {
            const entries = planReviews(db, user, input);
            for (const entry of entries) {
              log(
                db,
                user.name,
                "assignReviewer",
                entry.id + " → " + entry.reviewer,
              );
              log(db, user.name, "reserve", entry.id);
            }
            log(db, user.name, a, String(entries.length));
          } else {
            reserve(db, user, input);
            log(db, user.name, a, String(input.id));
          }
          db.exec("RELEASE booking");
        } catch (error) {
          db.exec("ROLLBACK TO booking; RELEASE booking");
          if (
            !(error instanceof Error) ||
            ![
              "CONFLICT",
              "STALE_VERSION",
              "INVALID_STATE",
              "SELF_REVIEW",
              "DEPENDENCY_BLOCKED",
              "FORBIDDEN",
            ].includes(error.message)
          )
            throw error;
          log(db, user.name, a + "_denied", error.message);
          return { body: { ok: false, error: error.message } };
        }
      } else if (["invite", "remove", "setRole", "analyze"].includes(a)) {
        if (user.role !== "owner") fail("FORBIDDEN");
        if (a === "invite") {
          const role = membershipRole(input.role);
          invite = code + "." + random();
          db.prepare("DELETE FROM invites WHERE expiry<=?").run(now);
          db.prepare("INSERT INTO invites VALUES(?,?,?)").run(
            hash(invite),
            role,
            now + 86400000,
          );
          log(db, user.name, a, role);
          scrubRetiredAccounts(db);
        } else if (a === "analyze") {
          if (!allowedAI(code)) fail("NOT_CONFIGURED");
          if (
            db
              .prepare("SELECT 1 FROM auth_log WHERE action='analyze' AND at>?")
              .get(new Date(now - 60000).toISOString())
          )
            fail("RATE_LIMITED");
          log(db, user.name, "analyze", "sample");
        } else {
          const { expectedRole, expectedAccess } = input;
          const target = memberTarget(db, input.id);
          const { id } = target;
          const role = a === "setRole" ? membershipRole(input.role) : "";
          if (expectedRole === undefined || expectedAccess === undefined)
            return fail("STALE_VERSION");
          if (
            typeof expectedAccess !== "string" ||
            !/^[a-f0-9]{64}$/.test(expectedAccess)
          )
            return fail("INVALID_INPUT");
          if (
            membershipRole(expectedRole) !== target.role ||
            expectedAccess !== view(db, user, code, cookie).memberAccess?.[id]
          )
            fail("STALE_VERSION");
          if (a === "setRole" && target.role === role) fail("INVALID_STATE");
          advanceAccess(db, id);
          demotion =
            a === "setRole" &&
            (role === "viewer" ||
              (role === "member" && target.role === "reviewer"));
          if (a === "remove") {
            removeTotp(db, id);
            clearSlotNotices(db, id);
          } else clearPending(db, id);
          revokeRecovery(db, id);
          removeFromProjects(db, user, id);
          if (target.role === "reviewer") {
            const revision = retirePilotReviewer(db, id);
            if (revision !== undefined)
              log(
                db,
                user.name,
                "pilotReviewerRemoved",
                JSON.stringify({ revision }),
              );
            invalidateVotes(db, id);
            invalidateTrialClaims(db, id);
          }
          const resetAccess =
            a === "remove" || role === "viewer" || target.role === "viewer";
          if (target.role === "reviewer" || resetAccess)
            clearAssignments(db, user, id);
          cancelReservations(db, id);
          if (resetAccess) {
            reopenPrivacy(db, id);
            // Legacy viewer accounts can still have pre-demotion rights.
            // Clear them before restoring any contributor role.
            cancelPending(db, id);
            clearAssignments(db, user, id, true);
            resetWorkspaceAccess(db, user, id);
            resetAvailability(db, id, a === "remove");
          }
          if (a === "remove") {
            db.prepare("UPDATE accounts SET enabled=0 WHERE id=?").run(id);
            retireAccount(db, id);
          } else
            db.prepare("UPDATE accounts SET role=? WHERE id=?").run(role, id);
          db.prepare("DELETE FROM sessions WHERE uid=?").run(id);
          scrubRetiredAccounts(db);
          log(
            db,
            user.name,
            a,
            String(target.name) + (a === "setRole" ? " → " + role : ""),
          );
        }
      } else {
        if (
          ![
            "create",
            "revise",
            "appeal",
            "verify",
            "changes",
            "decline",
            "grant",
            "revoke",
            "confirm",
            "withdraw",
            "share",
            "unshare",
            "export",
          ].includes(a)
        )
          fail("INVALID_INPUT");
        let replay = false;
        if (a !== "create") {
          // Bind a decision to the entire visible history, not just the content version.
          const retry =
            typeof input.requestId === "string" &&
            db
              .prepare(
                "SELECT 1 FROM work_retries WHERE actor=? AND request_id=?",
              )
              .get(user.id, input.requestId);
          replay = !!retry;
          if (!replay) {
            const item = snapshot(db, user).items.find(
              (row) => row.id === input.id,
            );
            if (!item) fail("NOT_FOUND");
            if (input.revision !== item!.history.length) fail("STALE_VERSION");
          }
        }
        const record = work(db, user, a, input);
        if (!replay && ["verify", "changes", "decline"].includes(a))
          selfResolvedItem = { item: record.id, reviewer: user.id };
        if (!replay && (a === "changes" || a === "decline"))
          closeForCorrection(db, record.id);
        credential = record.credential;
      }
      finishSlots(selfResolvedItem);
      return {
        body: {
          ok: true,
          workspace: view(db, user, code, cookie),
          invite,
          stats,
          ...(credential && signingRequired()
            ? {
                wallet: issueReceipt({
                  format: "curnul-private-v1",
                  credentials: [credential],
                }),
              }
            : { credential }),
        },
      };
    },
    dir,
    [
      "logout",
      "changePassword",
      "confirmTotp",
      "disableTotp",
      "recover",
      "revokeRecovery",
      "revokeOthers",
      "revokeInvites",
      "revokeSession",
      "revokeMemberSessions",
      "cancelNomination",
      "declineNomination",
      "unlink",
      "release",
      "dismissSlotNotice",
      "remove",
      "withdraw",
      "unshare",
      "revoke",
    ].includes(a) ||
      (a === "setPilot" && input.locked === true) ||
      (a === "pilotDecision" &&
        (input.decision === "cancel" || input.decision === "decline")) ||
      (a === "setAuthority" && input.limit === 0) ||
      (a === "assignReviewer" && input.reviewer === "") ||
      (a === "setProjectMember" && input.enabled === false) ||
      ((outcome: Result) => {
        if (a === "login") return outcome.body.ok ? "session" : true;
        return (
          repairOnly ||
          demotion ||
          (a === "declinePair" && outcome.body.ok) ||
          (a === "replySlot" &&
            input.response === "declined" &&
            outcome.body.ok) ||
          (outcome.body.ok && !!outcome.body.workspace?.trial?.stopped)
        );
      }),
    (a === "create" &&
      typeof input.requestId === "string" &&
      input.requestId.length > 0) ||
      a === "sync" ||
      a === "import" ||
      a === "saveCosts" ||
      a === "stopTrials" ||
      a === "submitTrial" ||
      (a === "setPilot" && input.locked === true) ||
      ["withdraw", "unshare", "revoke"].includes(a) ||
      a === "logout",
  ).catch((e) => {
    if (e instanceof Error && e.message === "INVALID_LOGIN" && a === "recover")
      fail("INVALID_RECOVERY");
    if (e instanceof Error && e.message === "INVALID_LOGIN" && a === "join")
      fail("INVALID_INVITE");
    if (e instanceof Error && e.message === "INVALID_LOGIN" && !isAuth)
      fail("UNAUTHORIZED");
    throw e;
  });
  if (a === "evaluateCase" && result.body.ok) {
    const reserved = ticket;
    if (!reserved || !mayEvaluate() || reserved.config !== evaluationConfig())
      return fail("NOT_CONFIGURED");
    const started = performance.now();
    const output = await analyzeVnptCase(reserved.id);
    const elapsedMs = Math.round(performance.now() - started);
    // Only persist a bounded label. Re-check the original principal and batch
    // after network I/O, then obtain a fresh, authorized report.
    await access(
      code,
      false,
      async (db) => {
        const now = Date.now();
        const actor = sessionActor(db, cookie, now);
        if (!actor) return fail("UNAUTHORIZED");
        checkBinding(actor, cookie, input);
        if (actor.role !== "owner") return fail("FORBIDDEN");
        if (!mayEvaluate()) return fail("NOT_CONFIGURED");
        const current = trials(db, actor, { action: "trialState" });
        if (
          current.stopped ||
          !current.scores.length ||
          current.revision !== reserved.revision
        )
          return fail("INVALID_STATE");
        finishEvaluation(
          db,
          reserved,
          output.ok ? output.label : null,
          now,
          elapsedMs,
        );
        if (output.ok) {
          const stop = stopUnsafeEvaluation(db, reserved.id, output.label, now);
          if (stop) log(db, "system", "stopTrials", JSON.stringify(stop));
        }
      },
      dir,
      true,
      true,
    );
    return execute(
      {
        action: "trialState",
        actorId: input.actorId,
        sessionTag: input.sessionTag,
      },
      cookie,
      dir,
    );
  }
  if (a === "analyze" && result.body.ok) {
    const analysis = await analyzeVnptSample();
    if (!analysis.ok)
      return fail(
        analysis.error === "not_configured"
          ? "NOT_CONFIGURED"
          : "PROVIDER_ERROR",
      );
    // The provider runs outside storage. Never release the pre-call view of
    // workspace data after a logout or change of session during the request.
    const current = await execute({ action: "state" }, cookie, dir);
    if (
      !current.body.ok ||
      !current.body.workspace ||
      current.body.workspace.actor.id !== input.actorId ||
      current.body.workspace.actor.role !== "owner" ||
      current.body.workspace.sessionTag !== input.sessionTag
    )
      return fail("UNAUTHORIZED");
    result.body.workspace = current.body.workspace;
    result.body.ai = analysis.text;
  }
  return result;
}
