import { privacyFindings } from "../shared/privacy";
import { PrivacyWarning } from "./Privacy";
import { useId, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import type { WorkRole } from "../shared/work";
import {
  canContribute,
  memberRole,
  ProjectSelect,
  projectValue,
  ScopeName,
} from "./Projects";

type Props = {
  vi: boolean;
  data: WorkspaceData;
  send: (action: string, fields: Record<string, unknown>) => void;
  busy: boolean;
};

export default function Nominations({ vi, data, send, busy }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const helpId = useId();
  const [summary, setSummary] = useState("");
  const projects = data.projects ?? [];
  const [scope, setScope] = useState(projects.length ? "" : "workspace");
  if (data.actor.role === "viewer") return null;
  const owner = data.actor.role === "owner";
  const nominations = data.nominations.filter(
    (n) =>
      owner ||
      (n.uid === data.actor.id &&
        (!n.projectId ||
          canContribute(projects.find((p) => p.id === n.projectId)?.role))),
  );
  if (!owner && !nominations.length) return null;

  const links = owner ? (data.inbox?.links ?? []) : [];
  const members = owner
    ? data.members.filter((m) => m.role === "member" || m.role === "reviewer")
    : [];
  const projectId = projectValue(scope, projects);
  const project = projects.find((p) => p.id === projectId);
  const eligible = members.filter(
    (m) => projectId === "" || canContribute(memberRole(project, m.id)),
  );
  const roles: Record<WorkRole, string> = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const states = {
    offered: t("Awaiting response", "Chờ phản hồi"),
    accepted: t("Accepted", "Đã nhận đề cử"),
    declined: t("Declined", "Đã từ chối"),
    inquiry: t("Clarification requested", "Đã yêu cầu làm rõ"),
    cancelled: t("Cancelled", "Đã hủy"),
    expired: t("Expired", "Đã hết hiệu lực"),
  };
  const questions = [
    ["role", t("My role", "Vai trò của tôi")],
    ["scope", t("Scope of work", "Phạm vi công việc")],
    ["other", t("Other", "Khác")],
  ];
  const title = summary.trim().normalize("NFKC");
  const normalized = title.toLowerCase();
  const findings = privacyFindings(title);
  const valid =
    !findings.length &&
    title.length > 0 &&
    title.length <= 100 &&
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} .,'()–_-]*$/u.test(title) &&
    !/\p{Nd}{7}|\bwww\.|\b[a-f0-9]{20,}\b/u.test(normalized) &&
    !links.some(({ linkId, ticket, sop }) =>
      [linkId, ticket, sop].some((id) => normalized.includes(id.toLowerCase())),
    );

  return (
    <section className="panel ws-box ws-stack">
      <h2>
        {owner
          ? t("Nominations", "Đề cử đóng góp")
          : t("Your nominations", "Đề cử của bạn")}
      </h2>
      <details className="scope-info">
        <summary>{t("Visibility", "Quyền xem")}</summary>
        <small>
          {data.pilot?.locked
            ? t(
                "Accepting submits the summary and role for internal review. The owner and assigned reviewer can see it.",
                "Khi bạn nhận đề cử, chủ sở hữu và người duyệt được chỉ định sẽ thấy tóm tắt và vai trò để xét duyệt nội bộ.",
              )
            : t(
                "Accepting submits the summary and role for review. The owner and assigned reviewer can see it. Sharing requires verification, separate contributor consent and an export grant.",
                "Khi bạn nhận đề cử, chủ sở hữu và người duyệt được chỉ định sẽ thấy tóm tắt và vai trò trong bản ghi chờ duyệt. Chỉ có thể chia sẻ sau khi xác minh, có sự đồng ý riêng của người đóng góp và được cấp quyền xuất.",
              )}
        </small>
      </details>
      {owner &&
        (!links.length || !members.length ? (
          <p className="ws-hint">
            {t(
              "Confirm a ticket and SOP pair in Import samples and invite a member or reviewer to nominate someone.",
              "Để đề cử, hãy xác nhận một cặp ticket và SOP ở mục Nhập dữ liệu mẫu rồi mời thành viên hoặc người duyệt.",
            )}
          </p>
        ) : (
          <form
            key={nominations.length}
            className="ws-stack"
            onSubmit={(event) => {
              event.preventDefault();
              const form = new FormData(event.currentTarget);
              const linkId = form.get("linkId");
              const uid = form.get("uid");
              const role = form.get("role");
              if (
                busy ||
                !valid ||
                !links.some((l) => l.linkId === linkId) ||
                projectId === undefined ||
                form.get("projectId") !== scope ||
                !eligible.some((m) => m.id === uid) ||
                typeof role !== "string" ||
                !Object.hasOwn(roles, role)
              )
                return;
              send("nominate", { linkId, uid, role, title, projectId });
            }}
          >
            <fieldset className="ws-stack" disabled={busy}>
              <ProjectSelect
                pilotLocked={data.pilot?.locked !== false}
                vi={vi}
                projects={projects}
                label={t("Nomination project", "Dự án đề cử")}
                onSelect={setScope}
              />
              {project && !eligible.length && (
                <p className="ws-hint">
                  {t(
                    "Add a member or reviewer to this project in Projects first.",
                    "Hãy thêm thành viên hoặc người duyệt vào dự án ở mục Dự án trước.",
                  )}
                </p>
              )}
              <label>
                {t("Confirmed pair", "Cặp đã xác nhận")}
                <select required name="linkId" defaultValue="">
                  <option value="">{t("Choose a pair", "Chọn cặp")}</option>
                  {links.map((link) => (
                    <option key={link.linkId} value={link.linkId}>
                      {link.ticket} ↔ {link.sop}
                    </option>
                  ))}
                </select>
              </label>
              <div className="ws-grid">
                <label>
                  {t("Nominee", "Người được đề cử")}
                  <select
                    key={JSON.stringify([scope, project?.revision])}
                    disabled={!eligible.length}
                    required
                    name="uid"
                    defaultValue=""
                  >
                    <option value="">
                      {t("Choose a person", "Chọn người")}
                    </option>
                    {eligible.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  {t("Proposed role", "Vai trò đề xuất")}
                  <select required name="role" defaultValue="">
                    <option value="">
                      {t("Choose a role", "Chọn vai trò")}
                    </option>
                    {Object.entries(roles).map(([value, text]) => (
                      <option key={value} value={value}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label>
                {t("Synthetic summary", "Tóm tắt giả lập")}
                <input
                  name="title"
                  maxLength={100}
                  required
                  value={summary}
                  onChange={(e) => setSummary(e.target.value)}
                  aria-describedby={helpId + " " + helpId + "-privacy"}
                  aria-invalid={!!summary && !valid}
                  placeholder={t(
                    "Reported a settlement issue",
                    "Phát hiện sai lệch khi quyết toán",
                  )}
                />
              </label>
              <small id={helpId}>
                {t(
                  "Up to 100 characters. Use fictional text without names, identifiers or internal details.",
                  "Tối đa 100 ký tự. Chỉ dùng nội dung giả lập, bỏ tên, mã định danh và chi tiết nội bộ.",
                )}
              </small>
              <PrivacyWarning
                id={helpId + "-privacy"}
                vi={vi}
                findings={findings}
              />
              {summary && !valid && !findings.length && (
                <p className="ws-error" role="alert">
                  {t(
                    "Remove identifiers or special characters.",
                    "Bỏ mã định danh hoặc ký tự đặc biệt.",
                  )}
                </p>
              )}
              <button
                className="btn primary"
                type="submit"
                disabled={!valid || !eligible.length}
              >
                {t("Send nomination", "Gửi đề cử")}
              </button>
            </fieldset>
          </form>
        ))}
      {nominations.map((n) => {
        const offered = n.state === "offered";
        const open = offered || n.state === "inquiry";
        const link = links.find((l) => l.linkId === n.linkId);
        const question = questions.find(([value]) => value === n.reason);
        return (
          <article className="ws-event ws-stack" key={n.id}>
            <div className="ws-row">
              <b>{n.title}</b>
              <ScopeName vi={vi} projects={projects} projectId={n.projectId} />
              <span>
                {roles[n.role]} · {states[n.state]}
              </span>
            </div>
            {owner && (
              <small>
                {data.members.find((m) => m.id === n.uid)?.name ??
                  t("Former member", "Cựu thành viên")}
                {link && ` · ${link.ticket} ↔ ${link.sop}`}
              </small>
            )}
            {question && (
              <p>
                {t("Question topic", "Nội dung cần làm rõ")} · {question[1]}
              </p>
            )}
            {owner && open && (
              <button
                type="button"
                className="btn"
                disabled={busy}
                onClick={() => send("cancelNomination", { id: n.id })}
              >
                {t("Cancel nomination", "Hủy đề cử")}
              </button>
            )}
            {!owner && open && (
              <div className="ws-row">
                {offered && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={() => send("acceptNomination", { id: n.id })}
                  >
                    {t("Accept nomination", "Nhận đề cử")}
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() => send("declineNomination", { id: n.id })}
                >
                  {t("Decline nomination", "Từ chối đề cử")}
                </button>
              </div>
            )}
            {!owner && offered && (
              <form
                className="ws-row"
                onSubmit={(e) => {
                  e.preventDefault();
                  const reason = new FormData(e.currentTarget).get("reason");
                  if (!busy && questions.some(([value]) => value === reason))
                    send("inquireNomination", { id: n.id, reason });
                }}
              >
                <label>
                  {t("Question topic", "Nội dung cần làm rõ")}
                  <select
                    name="reason"
                    required
                    disabled={busy}
                    defaultValue=""
                  >
                    <option value="">
                      {t("Choose a topic", "Chọn nội dung")}
                    </option>
                    {questions.map(([value, text]) => (
                      <option key={value} value={value}>
                        {text}
                      </option>
                    ))}
                  </select>
                </label>
                <button className="btn" type="submit" disabled={busy}>
                  {t("Ask for clarification", "Yêu cầu làm rõ")}
                </button>
              </form>
            )}
          </article>
        );
      })}
    </section>
  );
}
