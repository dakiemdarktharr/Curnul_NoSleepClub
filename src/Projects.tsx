import { useState } from "react";
import type { WorkspaceData } from "../shared/session";

type Project = WorkspaceData["projects"][number];
type ScopeProps = {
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
  return projects.find((project) => project.id === value)?.id;
}

export function ProjectSelect({ vi, projects, label, onSelect }: ScopeProps) {
  if (!projects.length)
    return <input type="hidden" name="projectId" value="workspace" />;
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
          <optgroup label={vi ? "Dự án riêng" : "Private projects"}>
            {projects.map((project) => (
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
        </select>
      </label>
      <small>
        {vi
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

export default function Projects({ vi, data, busy, send }: Props) {
  const [draft, setDraft] = useState("");
  if (data.actor.role !== "owner") return null;
  const t = (en: string, vn: string) => (vi ? vn : en);
  const members = data.members.filter((m) => m.role !== "owner");
  const name = draft.trim().normalize("NFC");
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
          {t(
            "You always have access as owner. Members see their own contributions, reviewers also see assigned work, and viewers see only shared credentials.",
            "Chủ sở hữu luôn có quyền truy cập. Thành viên xem đóng góp của mình, người duyệt xem thêm phiếu được giao, người xem chỉ thấy chứng nhận được chia sẻ.",
          )}
        </p>
        <form
          className="ws-row ws-project-create"
          onSubmit={async (event) => {
            event.preventDefault();
            if (
              !busy &&
              name &&
              !duplicate &&
              (await send("createProject", { name }))
            )
              setDraft("");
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
              aria-invalid={duplicate}
            />
          </label>
          <button className="btn primary" disabled={busy || !name || duplicate}>
            {t("Create project", "Tạo dự án")}
          </button>
        </form>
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
      {data.projects.map((project) => (
        <article key={project.id} className="panel ws-box ws-stack ws-project">
          <div className="ws-row">
            <h2>{project.name}</h2>
            <span className="ws-project-name">
              {t("Private project", "Dự án riêng")}
            </span>
          </div>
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
            const label =
              (included ? t("Remove ", "Gỡ ") : t("Add ", "Thêm ")) +
              person.name;
            return (
              <div className="ws-row ws-project-member" key={person.id}>
                <div>
                  <b>{person.name}</b>
                  <small>
                    {roles[person.role]} ·{" "}
                    {included
                      ? t("In project", "Đã tham gia")
                      : t("Outside project", "Chưa tham gia")}
                  </small>
                </div>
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
              </div>
            );
          })}
        </article>
      ))}
    </>
  );
}
