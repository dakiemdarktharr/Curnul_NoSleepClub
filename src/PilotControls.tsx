import { useEffect, useState } from "react";
import { LockKeyhole, ShieldCheck } from "lucide-react";
import "./pilotControls.css";
import type { WorkspaceData } from "../shared/session";

export default function PilotControls({
  vi,
  pilot,
  review,
  organization = false,
  upgrade = false,
  candidates = 0,
  reviewers = 0,
  deciding = false,
  busy,
  clockOffset,
  send,
}: {
  vi: boolean;
  review?: WorkspaceData["pilotReview"];
  organization?: boolean;
  upgrade?: boolean;
  candidates?: number;
  reviewers?: number;
  deciding?: boolean;
  busy: boolean;
  clockOffset: number;
  pilot: WorkspaceData["pilot"];
  send: (action: string, fields: Record<string, unknown>) => void;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const { locked, revision } = pilot;
  const [requireReview, setRequireReview] = useState(false);
  const deadline = review?.pendingUntil;
  const [, setTick] = useState(0);
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setTimeout(
      () => setTick((t) => t + 1),
      Math.max(0, deadline - (Date.now() + clockOffset) + 1),
    );
    return () => window.clearTimeout(timer);
  }, [deadline, clockOffset]);
  const pending = !!deadline && deadline > Date.now() + clockOffset;
  const org = organization || upgrade || !!review?.organization;
  const guarded = org || reviewers > 0 || requireReview;
  const orgRule = t(
    "Only reviewers designated by the organization can approve. Local accounts cannot approve.",
    "Chỉ người duyệt do tổ chức chỉ định được mở khóa. Tài khoản cục bộ không được duyệt.",
  );
  const upgradeTitle = t(
    "Apply organization policy",
    "Áp dụng chính sách tổ chức",
  );
  const upgradeNotice = t(
    "Sharing stays locked. This cancels any earlier request and updates the reviewer list.",
    "Nhóm vẫn bị khóa. Thao tác này hủy yêu cầu cũ và cập nhật danh sách người duyệt.",
  );
  const setup = t(
    "Ask the administrator to designate a staff account. After organization sign-in, grant it the reviewer role and refresh.",
    "Nhờ quản trị viên chỉ định tài khoản nhân viên. Sau khi người đó đăng nhập qua tổ chức, cấp quyền duyệt trong nhóm rồi tải lại.",
  );
  const button = locked
    ? t("Unlock sharing and downloads", "Mở khóa chia sẻ và tải xuống")
    : t("Lock sharing and downloads", "Khóa chia sẻ và tải xuống");
  const changes = locked
    ? t(
        "Unlocking restores no permissions. A reviewer must grant export again before a contributor can download or choose to share a credential again.",
        "Mở khóa không khôi phục quyền cũ. Người duyệt cần cấp lại quyền xuất để tác giả có thể tải chứng nhận hoặc chủ động chia sẻ lại.",
      )
    : t(
        "Locking permanently clears all export grants and stops all credential sharing across this workspace and its projects. You can unlock later. Each credential will need a new grant and a new sharing decision.",
        "Khóa sẽ thu hồi vĩnh viễn các quyền xuất hiện có và ngừng chia sẻ mọi chứng nhận trong không gian này, kể cả các dự án. Bạn có thể mở khóa sau. Mỗi chứng nhận cần được cấp quyền mới và tác giả phải chủ động chia sẻ lại.",
      );
  const retained = t(
    "Internal reviews and credit confirmations remain intact. Previously downloaded files are unaffected.",
    "Kết quả duyệt nội bộ và xác nhận ghi công được giữ nguyên. Tệp đã tải trước đó không bị ảnh hưởng.",
  );
  const rule = org
    ? orgRule
    : guarded
      ? t(
          "Unlocking will require a separate reviewer account. If none remain, appoint replacements first.",
          "Mở khóa cần một tài khoản người duyệt khác. Nếu hết người duyệt, phải chỉ định người thay thế trước.",
        )
      : t(
          "Demo mode · The owner can unlock alone if there are no reviewers at lock time.",
          "Chế độ demo · Chủ nhóm có thể tự mở khóa nếu lúc khóa chưa có người duyệt.",
        );
  const consequence = t(
    "Approval unlocks the whole workspace. Existing export grants and sharing stay revoked.",
    "Phê duyệt sẽ mở khóa toàn nhóm. Quyền xuất và chia sẻ cũ vẫn bị thu hồi.",
  );
  const actions = {
    request: t("Request unlock", "Yêu cầu mở khóa"),
    cancel: t("Cancel request", "Hủy yêu cầu"),
    approve: t("Approve unlock", "Duyệt mở khóa"),
    decline: t("Keep locked", "Giữ khóa"),
    replace: t("Assign current reviewers", "Chỉ định người duyệt hiện tại"),
  };
  const decision = (option: keyof typeof actions, detail: string) => (
    <button
      type="button"
      disabled={busy}
      className={"btn" + (option === "approve" ? " ws-danger" : "")}
      onClick={() => {
        if (
          window.confirm(
            actions[option] + "?" + String.fromCharCode(10) + detail,
          )
        )
          send("pilotDecision", { revision, decision: option });
      }}
    >
      {actions[option]}
    </button>
  );
  const remains = t(
    "Sharing and downloads will stay locked.",
    "Chia sẻ và tải xuống vẫn bị khóa.",
  );
  const windowText = t(
    "One eligible reviewer must approve within 24 hours.",
    "Cần một người duyệt đủ quyền chấp thuận trong 24 giờ.",
  );
  const replacement = t(
    "Only active reviewers who have not lost eligibility can join this review. A fresh request will be needed.",
    "Chỉ người duyệt đang hoạt động và chưa từng mất quyền trong đợt khóa này mới được tham gia. Cần gửi yêu cầu mới.",
  );
  if (deciding && (!pending || !review)) return null;
  return (
    <section className="panel ws-box ws-stack pilot-controls">
      <h2>
        {deciding
          ? t("Unlock request", "Yêu cầu mở khóa")
          : t("Pilot controls", "Kiểm soát thử nghiệm")}
      </h2>
      {org && (
        <div className="pilot-org">
          <ShieldCheck size={19} aria-hidden="true" />
          <b>{t("Organization approval", "Phê duyệt qua tổ chức")}</b>
          {!deciding && (!locked || upgrade || !review?.eligible) && (
            <span>
              {t("Available", "Sẵn sàng")} · {candidates}
            </span>
          )}
        </div>
      )}
      {org && !deciding && !candidates && !review?.eligible && (
        <small>{setup}</small>
      )}
      {locked && (upgrade || (org && !review)) ? (
        <>
          <small>
            {upgradeNotice} {orgRule}
          </small>
          <div className="ws-row">
            <button
              type="button"
              className="btn"
              disabled={busy || !upgrade}
              onClick={() => {
                if (window.confirm(upgradeTitle + "? " + upgradeNotice))
                  send("setPilot", {
                    revision,
                    locked: true,
                    requireOrganization: true,
                  });
              }}
            >
              {upgradeTitle}
            </button>
          </div>
        </>
      ) : locked && review ? (
        <>
          <div className="pilot-review">
            <div>
              <LockKeyhole size={18} aria-hidden="true" />
              {t("Locked", "Đã khóa")} · {t("Revision", "Phiên bản")} {revision}
            </div>
            <div>
              <ShieldCheck size={18} aria-hidden="true" />
              {t("Eligible reviewers", "Người có quyền duyệt")}{" "}
              <strong>{review.eligible}</strong>
            </div>
          </div>
          {pending && deadline ? (
            <>
              <div role="status">
                {t("Review by", "Hạn duyệt")} ·{" "}
                <time dateTime={new Date(deadline).toISOString()}>
                  {new Date(deadline).toLocaleString(vi ? "vi-VN" : "en-GB", {
                    timeZone: "Asia/Ho_Chi_Minh",
                    hourCycle: "h23",
                  })}{" "}
                  (UTC+7)
                </time>
              </div>
              <small>{consequence}</small>
              <div className="ws-row">
                {deciding ? (
                  <>
                    {decision("decline", remains)}
                    {decision("approve", consequence)}
                  </>
                ) : (
                  decision("cancel", remains)
                )}
              </div>
            </>
          ) : review.eligible ? (
            <>
              <small>
                {windowText} {consequence}
              </small>
              <div className="ws-row">{decision("request", windowText)}</div>
            </>
          ) : (
            <>
              <small>
                {org
                  ? orgRule
                  : t(
                      "Invite a new reviewer, then refresh this page.",
                      "Mời người duyệt mới rồi tải lại trang.",
                    )}{" "}
                {replacement}
              </small>
              {(org ? candidates > 0 : reviewers > 0) && (
                <div className="ws-row">{decision("replace", replacement)}</div>
              )}
            </>
          )}
        </>
      ) : (
        <>
          <small>{changes}</small>
          {!locked && !org && reviewers === 0 && (
            <label className="pilot-choice">
              <input
                type="checkbox"
                checked={requireReview}
                disabled={busy}
                onChange={(e) => setRequireReview(e.target.checked)}
              />
              {t(
                "Require a reviewer to unlock",
                "Bắt buộc có người duyệt mở khóa",
              )}
            </label>
          )}
          {!locked && <strong>{rule}</strong>}
          <div className="ws-row">
            <button
              className={locked ? "btn" : "btn ws-danger"}
              type="button"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    [button + "?", changes, locked ? "" : rule, retained]
                      .filter(Boolean)
                      .join("\n\n"),
                  )
                )
                  send("setPilot", {
                    locked: !locked,
                    revision,
                    ...(!locked && guarded ? { requireReview: true } : {}),
                    ...(org ? { requireOrganization: true } : {}),
                  });
              }}
            >
              {button}
            </button>
          </div>
        </>
      )}
      <small>{retained}</small>
    </section>
  );
}

export function auditLabels(
  entry: WorkspaceData["audit"][number],
  vi: boolean,
  members: WorkspaceData["members"] = [],
) {
  const { action, target } = entry;
  if (action === "revokeMemberSessions")
    return {
      action: vi ? "Buộc thành viên đăng xuất" : "Forced member sign-out",
      target: members.find((member) => member.id === target)?.name ?? target,
    };
  if (action === "switchWorkspaceIn")
    return {
      action: vi ? "Chuyển vào nhóm" : "Switched into workspace",
      target: "",
    };
  if (action === "switchWorkspaceOut")
    return {
      action: vi ? "Chuyển khỏi nhóm" : "Switched out of workspace",
      target: "",
    };
  if (!["pilotDecision", "setPilot", "pilotReviewerRemoved"].includes(action))
    return entry;
  const t = (en: string, vn: string) => (vi ? vn : en);
  try {
    const info = JSON.parse(target);
    if (!Number.isSafeInteger(info?.revision)) return entry;
    const version =
      t("Revision", "Phiên bản") +
      " " +
      info.revision +
      (info.organization === true ? " · OIDC" : "");
    if (action === "pilotReviewerRemoved")
      return {
        action: t(
          "Reviewer removed from unlock list",
          "Gỡ quyền duyệt mở khóa",
        ),
        target: version,
      };
    if (
      action === "setPilot" &&
      typeof info.locked === "boolean" &&
      Number.isSafeInteger(info.cleared)
    )
      return {
        action:
          info.upgrade === true
            ? t("Organization policy applied", "Đã áp dụng chính sách tổ chức")
            : info.locked
              ? t("Sharing locked", "Đã khóa chia sẻ")
              : t("Owner unlocked sharing", "Chủ nhóm mở khóa"),
        target: info.locked
          ? version +
            " · " +
            t("Grants cleared", "Phiếu thu hồi quyền") +
            " " +
            info.cleared
          : version,
      };
    if (action === "pilotDecision") {
      const labels = new Map([
        ["request", t("Unlock requested", "Đã yêu cầu mở khóa")],
        ["cancel", t("Unlock cancelled", "Đã hủy yêu cầu")],
        ["approve", t("Unlock approved", "Đã duyệt mở khóa")],
        ["decline", t("Unlock declined", "Đã từ chối mở khóa")],
        ["replace", t("Reviewers replaced", "Đã thay người duyệt")],
      ]);
      const label = labels.get(info.decision);
      if (label) return { action: label, target: version };
    }
  } catch {
    /* Keep earlier audit entries readable in their original format. */
  }
  return entry;
}
