import { privacyFindings } from "../shared/privacy";
import { PrivacyWarning } from "./Privacy";
import { useId, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import type { Actor } from "../shared/work";
import { TeamSop } from "./TeamSop";
import { SopImpact } from "./SopImpact";
import { ReviewLimits } from "./ReviewLimits";

type Project = WorkspaceData["projects"][number];
export function canContribute(role?: Actor["role"]) {
  return role === "member" || role === "reviewer" || role === "owner";
}

export function memberRole(project: Project | undefined, uid: string) {
  return project?.memberIds?.includes(uid)
    ? project.memberRoles?.[uid]
    : undefined;
}
type ScopeProps = {
  pilotLocked: boolean;
  vi: boolean;
  projects: Project[];
  label: string;
  onSelect?: (value: string) => void;
};

// Keep the required placeholder distinct from an explicit workspace choice.
export function projectValue(
  value: FormDataEntryValue | null,
  projects: Project[],
) {
  if (value === "workspace") return "";
  return projects.find(
    (project) => project.id === value && canContribute(project.role),
  )?.id;
}

export function ProjectSelect({
  vi,
  projects,
  label,
  onSelect,
  pilotLocked,
}: ScopeProps) {
  if (!projects.length)
    return <input type="hidden" name="projectId" value="workspace" />;
  const writable = projects.filter((project) => canContribute(project.role));
  return (
    <div className="ws-project-choice">
      <label>
        {label}
        <select
          aria-label={label}
          name="projectId"
          required
          defaultValue=""
          onChange={(event) => onSelect?.(event.target.value)}
        >
          <option value="">{vi ? "Chọn phạm vi" : "Choose scope"}</option>
          <option value="workspace">
            {vi ? "Toàn không gian" : "Workspace"}
          </option>
          {writable.length > 0 && (
            <optgroup label={vi ? "Dự án riêng" : "Private projects"}>
              {writable.map((project) => (
                <option key={project.id} value={project.id}>
                  {[
                    "workspace",
                    "toàn không gian",
                    "choose scope",
                    "chọn phạm vi",
                  ].includes(project.name.toLowerCase())
                    ? (vi ? "Dự án · " : "Project · ") + project.name
                    : project.name}
                </option>
              ))}
            </optgroup>
          )}
        </select>
      </label>
      {!writable.length && (
        <small>
          {vi
            ? "Bạn chỉ có quyền xem trong các dự án hiện tại. Chọn toàn không gian nếu muốn gửi ngoài dự án."
            : "Your projects are view-only. Select Workspace to submit outside a project."}
        </small>
      )}
      <small>
        {pilotLocked
          ? vi
            ? "Không thể đổi phạm vi sau khi gửi."
            : "Scope is fixed after submission."
          : vi
            ? "Không thể đổi phạm vi sau khi gửi. Nếu chọn toàn không gian, mọi người có vai trò xem đều có thể thấy chứng nhận khi bạn chia sẻ."
            : "Scope is fixed after submission. Workspace credentials can be seen by all workspace viewers once shared."}
      </small>
    </div>
  );
}

export function ScopeName({
  vi,
  projects,
  projectId,
}: Pick<ScopeProps, "vi" | "projects"> & { projectId?: string }) {
  const project = projects.find((p) => p.id === projectId);
  return (
    <span className="ws-project-name">
      {projectId
        ? (vi ? "Dự án · " : "Project · ") +
          (project?.name ?? (vi ? "Không còn quyền xem" : "Access unavailable"))
        : vi
          ? "Toàn không gian"
          : "Workspace"}
    </span>
  );
}

type Props = {
  vi: boolean;
  data: WorkspaceData;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

function ProjectRole({
  vi,
  project,
  person,
  current,
  busy,
  send,
  roles,
}: Omit<Props, "data"> & {
  project: Project;
  person: Actor;
  current?: Actor["role"];
  roles: Record<Actor["role"], string>;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [draft, setDraft] = useState(current ?? person.role);
  const changed = current !== draft;
  return (
    <form
      className="ws-project-role"
      onSubmit={(event) => {
        event.preventDefault();
        if (!busy && changed)
          void send(current ? "setProjectRole" : "setProjectMember", {
            ...(!current ? { enabled: true } : {}),
            uid: person.id,
            revision: project.revision,
            projectId: project.id,
            role: draft,
          });
      }}
    >
      <label>
        {t("Project role", "Vai trò dự án")}
        <select
          aria-label={
            t("Project role for ", "Vai trò dự án của ") + person.name
          }
          value={draft}
          onChange={(event) => setDraft(event.target.value as Actor["role"])}
        >
          {(["member", "reviewer", "viewer"] as const).map((role) => (
            <option key={role} value={role}>
              {roles[role]}
            </option>
          ))}
        </select>
      </label>
      <button
        className="btn"
        disabled={busy || !changed}
        aria-label={
          (current
            ? t("Save role for ", "Lưu vai trò của ")
            : t("Add ", "Thêm ")) + person.name
        }
      >
        {current ? t("Save role", "Lưu vai trò") : t("Add", "Thêm")}
      </button>
      {current && changed && (
        <small role="status">
          {current === "reviewer" &&
            t(
              "This clears review assignments and bookings in this project. ",
              "Các phiếu được giao duyệt và lịch đã giữ trong dự án này sẽ bị gỡ. ",
            )}
          {draft === "viewer" &&
            t(
              "Viewer access hides authored work, cancels pending nominations and revokes consent, sharing and export grants. ",
              "Khi chỉ được xem, người này không còn thấy đóng góp của mình. Đề cử đang chờ bị hủy, xác nhận ghi công, chia sẻ và quyền xuất bị thu hồi. ",
            )}
          {t(
            "The workspace role stays the same.",
            "Vai trò trong toàn không gian giữ nguyên.",
          )}
        </small>
      )}
    </form>
  );
}

export default function Projects({
  vi,
  data,
  busy,
  send,
  now,
  clockOffset,
}: Props & { now: number; clockOffset: number }) {
  const privacyId = useId();
  const [draft, setDraft] = useState("");
  const [controlled, setControlled] = useState(false);
  if (data.actor.role !== "owner") return null;
  const t = (en: string, vn: string) => (vi ? vn : en);
  const members = data.members.filter((m) => m.role !== "owner");
  const name = draft.trim().normalize("NFC");
  const findings = privacyFindings(name);
  const duplicate = data.projects.some(
    (project) => project.name.toLowerCase() === name.toLowerCase(),
  );
  const roles = {
    owner: t("Owner", "Chủ sở hữu"),
    member: t("Member", "Thành viên"),
    reviewer: t("Reviewer", "Người duyệt"),
    viewer: t("Viewer", "Người xem"),
  };
  const warning = t(
    "Removal hides project data, clears review assignments and cancels open nominations. For this person's contributions, it also ends sharing, consent and export grants. Rejoining restores access only.",
    "Khi gỡ một người, họ mất quyền xem dự án, các phân công duyệt và đề cử đang chờ. Đóng góp của họ ngừng chia sẻ, mất xác nhận ghi công và quyền xuất. Thêm lại chỉ khôi phục quyền truy cập.",
  );
  return (
    <>
      <section className="panel ws-box ws-stack">
        <h2>{t("Private projects", "Dự án riêng")}</h2>
        <p>
          {data.pilot?.locked
            ? t(
                "Choose a role before adding someone. Owners retain access. Members see their contributions and reviewers also see assigned work. Viewers cannot see credentials while the pilot lock is active.",
                "Chọn vai trò trước khi thêm người. Chủ sở hữu luôn có quyền truy cập. Thành viên thấy đóng góp của mình, người duyệt thấy thêm phiếu được giao. Người xem không thấy chứng nhận khi đang khóa thử nghiệm.",
              )
            : t(
                "Choose a role before adding someone. You always have access as owner. Members see their own contributions, reviewers also see assigned work, and viewers see only shared credentials.",
                "Chọn vai trò trước khi thêm người. Chủ sở hữu luôn có quyền truy cập. Thành viên xem đóng góp của mình, người duyệt xem thêm phiếu được giao, người xem chỉ thấy chứng nhận được chia sẻ.",
              )}
        </p>
        <small>
          {t(
            "New members start with their workspace role. You can change their role here for this project only. Workspace viewers always remain viewers.",
            "Khi được thêm vào dự án, mỗi người giữ vai trò đang có trong không gian. Bạn có thể đổi riêng vai trò trong dự án này. Người chỉ có quyền xem ở cấp không gian luôn giữ quyền xem.",
          )}
        </small>
        <form
          className="ws-row ws-project-create"
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              !busy &&
              name &&
              !duplicate &&
              !findings.length &&
              (await send("createProject", { name, controlled }))
            ) {
              setDraft("");
              setControlled(false);
            }
          }}
        >
          <label>
            {t("Project name", "Tên dự án")}
            <input
              required
              name="name"
              maxLength={80}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              aria-invalid={duplicate || !!findings.length}
              aria-describedby={privacyId}
            />
          </label>
          <label className="ws-limit-toggle">
            <input
              type="checkbox"
              checked={controlled}
              onChange={(event) => setControlled(event.target.checked)}
            />
            {t("Require review limits", "Bắt buộc hạn mức duyệt")}
          </label>
          <button
            className="btn primary"
            disabled={busy || !name || duplicate || !!findings.length}
          >
            {t("Create project", "Tạo dự án")}
          </button>
        </form>
        <small>
          {t(
            "This choice is permanent. With limits on, the owner sets a synthetic amount for each contribution. Only independent reviewers with a matching limit can decide.",
            "Không thể đổi lựa chọn này sau khi tạo dự án. Khi bật hạn mức, chủ sở hữu đặt số tiền giả lập cho từng phiếu. Chỉ người duyệt độc lập có hạn mức phù hợp được quyết định.",
          )}
        </small>
        <PrivacyWarning vi={vi} findings={findings} id={privacyId} />
        {duplicate && (
          <small className="ws-danger" role="alert">
            {t(
              "This project name is already in use.",
              "Tên dự án này đã được sử dụng.",
            )}
          </small>
        )}
        <small>
          {t(
            "Use a unique fictional name, up to 80 characters. Names are case-insensitive.",
            "Dùng tên giả lập, tối đa 80 ký tự. Tên không được trùng kể cả khi viết hoa khác nhau.",
          )}
        </small>
        {data.projects.length > 0 && (
          <small className="ws-hint">{warning}</small>
        )}
      </section>
      {data.projects.some((p) => p.sopQueue?.length) && (
        <TeamSop
          data={data}
          vi={vi}
          busy={busy}
          send={send}
          clockOffset={clockOffset}
          now={now}
        />
      )}
      {data.projects.map((project) => (
        <article key={project.id} className="panel ws-box ws-stack ws-project">
          <div className="ws-row">
            <h2>{project.name}</h2>
            <span className="ws-project-name">
              {t("Private project", "Dự án riêng")}
            </span>
          </div>
          {project.controlled && project.sopQueue?.length ? (
            <SopImpact
              vi={vi}
              now={now}
              queue={project.sopQueue}
              pairs={data.pairs}
              refreshAt={project.sopRefreshAt}
              authorities={project.authorities}
              clockOffset={clockOffset}
              items={data.items}
            />
          ) : null}
          {project.controlled && (
            <ReviewLimits
              vi={vi}
              key={project.revision}
              project={project}
              people={members.filter(
                (m) => memberRole(project, m.id) === "reviewer",
              )}
              send={send}
            />
          )}
          {!members.length && (
            <p>
              {t(
                "Invite teammates in Members to add them here.",
                "Mời người tham gia ở mục Thành viên để thêm họ vào dự án.",
              )}
            </p>
          )}
          {members.map((person) => {
            const included = project.memberIds?.includes(person.id);
            const current = memberRole(project, person.id);
            const label =
              (included ? t("Remove ", "Gỡ ") : t("Add ", "Thêm ")) +
              person.name;
            return (
              <div className="ws-row ws-project-member" key={person.id}>
                <div>
                  <b>{person.name}</b>
                  <small>
                    {t("Workspace", "Toàn không gian")} · {roles[person.role]}
                  </small>
                  <small>
                    {included && current
                      ? t("In project", "Trong dự án") + " · " + roles[current]
                      : t("Outside project", "Chưa tham gia")}
                  </small>
                </div>
                {canContribute(person.role) && (
                  <ProjectRole
                    key={project.revision}
                    vi={vi}
                    project={project}
                    person={person}
                    current={current}
                    busy={busy}
                    send={send}
                    roles={roles}
                  />
                )}
                {(included || !canContribute(person.role)) && (
                  <button
                    type="button"
                    className={included ? "btn ws-danger" : "btn"}
                    disabled={busy || !project.memberIds}
                    aria-label={label}
                    onClick={() => {
                      if (
                        included &&
                        !window.confirm(
                          t(
                            `Remove ${person.name} from ${project.name}?`,
                            `Gỡ ${person.name} khỏi ${project.name}?`,
                          ) +
                            "\n\n" +
                            warning,
                        )
                      )
                        return;
                      void send("setProjectMember", {
                        projectId: project.id,
                        revision: project.revision,
                        uid: person.id,
                        enabled: !included,
                      });
                    }}
                  >
                    {included ? t("Remove", "Gỡ") : t("Add", "Thêm")}
                  </button>
                )}
              </div>
            );
          })}
        </article>
      ))}
    </>
  );
}
