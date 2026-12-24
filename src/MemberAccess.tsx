import { useState } from "react";
import type { WorkspaceData } from "../shared/session";
import type { Actor } from "../shared/work";
import "./memberAccess.css";

type Props = {
  member: Actor;
  data: WorkspaceData;
  vi: boolean;
  roles: Record<Actor["role"], string>;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

export function TeamReviewActivity({
  vi,
  impact,
}: {
  vi: boolean;
  impact: NonNullable<WorkspaceData["reviewImpact"]>;
}) {
  return (
    <section className="team-review-activity">
      <h3>{vi ? "Duyệt SOP · Toàn nhóm" : "SOP review · Whole team"}</h3>
      <dl>
        <div>
          <dt>{vi ? "Phiếu chưa khóa" : "Unlocked votes"}</dt>
          <dd>{impact.unlockedVotes}</dd>
        </div>
        <div>
          <dt>{vi ? "Ca đang xử lý" : "Active cases"}</dt>
          <dd>{impact.activeClaims}</dd>
        </div>
      </dl>
    </section>
  );
}

export function MemberAccess({ member, data, vi, roles, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [role, setRole] = useState(member.role);
  const { name, id } = member;
  const expectedAccess = data.memberAccess?.[id];
  const guard = data.memberSessionGuards?.[id];
  const editable =
    data.actor.role === "owner" &&
    member.role !== "owner" &&
    data.actor.id !== id;
  const federated = data.federatedIds?.includes(id);
  const suspended = federated && data.suspendedReviewerIds?.includes(id);
  const identity = suspended
    ? t("Organization sign-in suspended", "Đăng nhập qua tổ chức đã tạm dừng")
    : federated
      ? t("Organization sign-in", "Đăng nhập qua tổ chức")
      : null;
  const scope = federated
    ? t(
        "Other workspaces and the identity provider are unaffected.",
        "Các nhóm khác và nhà cung cấp danh tính không bị ảnh hưởng.",
      )
    : "";
  const owned = data.items.filter((item) => item.authorId === id);
  const metrics = [
    [
      t("Projects", "Dự án"),
      data.projects.filter((p) => p.memberIds?.includes(id)).length,
    ],
    [
      t("Export grants", "Quyền xuất"),
      owned.filter((item) => item.granted).length,
    ],
    [t("Shared", "Đang chia sẻ"), owned.filter((item) => item.shared).length],
    [
      t("Review slots", "Ca duyệt"),
      data.slots.filter((slot) => slot.reviewer === id || slot.secondary === id)
        .length,
    ],
  ] as const;
  function signOut() {
    if (!editable || !guard || busy) return;
    const lines = [
      t(
        `Sign ${name} out of this workspace on all devices?`,
        `Buộc ${name} đăng xuất khỏi nhóm này trên mọi thiết bị?`,
      ),
      scope,
      federated
        ? t(
            "Signing in again requires the organization’s permission.",
            "Chỉ có thể đăng nhập lại khi tổ chức cho phép.",
          )
        : t("They can sign in again.", "Thành viên có thể đăng nhập lại."),
      t(
        "Their role, permissions and two-step verification settings stay the same.",
        "Vai trò, quyền truy cập và cài đặt xác thực hai bước vẫn giữ nguyên.",
      ),
    ];
    if (window.confirm(lines.filter(Boolean).join("\n")))
      void send("revokeMemberSessions", {
        id,
        expectedRole: member.role,
        expectedSessions: guard,
      });
  }
  function change(remove: boolean) {
    if (
      !expectedAccess ||
      !editable ||
      busy ||
      (!remove && role === member.role)
    )
      return;
    const lines = [
      remove
        ? t(
            `Permanently remove ${name} from this workspace?`,
            `Xóa vĩnh viễn ${name} khỏi nhóm này?`,
          )
        : name + " · " + roles[member.role] + " → " + roles[role],
      t(
        "Their sessions end and project access is removed only in this workspace.",
        "Chỉ các phiên và quyền truy cập dự án trong nhóm này bị thu hồi.",
      ),
      scope,
      remove
        ? t(
            "Local sign-in data is cleared. The name and work history stay on file. This account still counts toward the 50-account limit.",
            "Dữ liệu đăng nhập cục bộ sẽ bị xóa. Nhóm vẫn giữ tên và lịch sử công việc. Tài khoản vẫn tính vào giới hạn 50 người.",
          )
        : "",
      remove || role === "viewer"
        ? t(
            "Sharing and export permissions end. Downloaded copies remain.",
            "Quyền chia sẻ và xuất bị thu hồi. Bản đã tải xuống vẫn còn.",
          )
        : t(
            "Project grants must be issued again.",
            "Cần cấp lại quyền xuất của dự án.",
          ),
      member.role === "reviewer" && data.reviewImpact?.unlockedVotes
        ? t(
            "This reviewer’s unlocked votes and any rulings that depend on them will be withdrawn.",
            "Phiếu chưa khóa của người này và các phán quyết dựa trên đó sẽ bị rút.",
          )
        : "",
      member.role === "reviewer" && data.reviewImpact?.activeClaims
        ? t(
            "Any timed case this reviewer is handling will need another reviewer.",
            "Ca tính giờ người này đang xử lý sẽ cần người khác tiếp nhận.",
          )
        : "",
      member.role === "reviewer" && data.pilotReview?.pendingUntil
        ? t(
            "Removing a designated reviewer cancels the pending unlock request. Sharing stays locked.",
            "Gỡ quyền của người trong danh sách duyệt sẽ hủy yêu cầu mở khóa đang chờ. Chia sẻ vẫn bị khóa.",
          )
        : "",
      member.role === "reviewer" && data.pilotReview?.eligible === 1
        ? t(
            "If this is the last eligible approver, designate a replacement before requesting unlock again.",
            "Nếu đây là người cuối cùng đủ quyền mở khóa, cần chỉ định người thay thế trước khi gửi yêu cầu mới.",
          )
        : "",
      !remove && !federated
        ? t(
            "Local recovery codes expire. Two-step sign-in stays on if enabled.",
            "Mã khôi phục cũ hết hiệu lực. Xác thực hai bước vẫn được giữ nếu đã bật.",
          )
        : "",
    ];
    if (window.confirm(lines.filter(Boolean).join("\n")))
      void send(remove ? "remove" : "setRole", {
        id,
        expectedRole: member.role,
        expectedAccess,
        ...(!remove && { role }),
      });
  }
  return (
    <section className="panel ws-box member-access">
      <div className="ws-row">
        <b>{name}</b>
        <span>{roles[member.role]}</span>
        {identity && <small>{identity}</small>}
      </div>
      {editable && (
        <>
          {suspended && (
            <p className="member-suspension-note">
              {t(
                "Restoring the configuration may reactivate unexpired sessions. Force sign-out before restoring it, or remove this member to permanently revoke access to this workspace.",
                "Khôi phục cấu hình có thể kích hoạt lại các phiên chưa hết hạn. Hãy buộc đăng xuất trước khi khôi phục, hoặc xóa thành viên để thu hồi vĩnh viễn quyền truy cập nhóm này.",
              )}
            </p>
          )}
          <dl>
            {metrics.map(([label, count]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{count}</dd>
              </div>
            ))}
          </dl>
          {(!expectedAccess || !guard) && (
            <p role="status">
              {t("Refresh to manage access.", "Tải lại để quản lý quyền.")}
            </p>
          )}
          <div className="ws-row">
            <select
              aria-label={t("Role for ", "Vai trò của ") + name}
              value={role}
              onChange={(e) => setRole(e.target.value as Actor["role"])}
              disabled={busy}
            >
              {(["member", "reviewer", "viewer"] as const).map((value) => (
                <option key={value} value={value}>
                  {roles[value]}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="btn"
              disabled={!expectedAccess || busy || role === member.role}
              onClick={() => change(false)}
            >
              {t("Update role", "Đổi vai trò")}
            </button>
            <button
              type="button"
              className="btn member-sign-out"
              aria-label={t("Force sign-out for ", "Buộc đăng xuất ") + name}
              disabled={!guard || busy}
              onClick={signOut}
            >
              {t("Force sign-out", "Buộc đăng xuất")}
            </button>
            <button
              type="button"
              className="btn ws-danger"
              disabled={!expectedAccess || busy}
              onClick={() => change(true)}
            >
              {t("Remove", "Xóa")}
            </button>
          </div>
        </>
      )}
    </section>
  );
}
