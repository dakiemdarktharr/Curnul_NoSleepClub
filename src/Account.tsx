import { useId, useState, type FormEvent } from "react";
import type { WorkspaceData } from "../shared/session";
import { RecoverySettings } from "./Recovery";
import { TwoStep, OtpField } from "./TwoStep";
import "./account.css";

type Props = {
  vi: boolean;
  clockOffset: number;
  data: WorkspaceData;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
  recoveryCode: string;
  totpSecret: string;
  hideRecovery: () => void;
};

export default function Account({
  clockOffset,
  vi,
  data,
  busy,
  send,
  recoveryCode,
  totpSecret,
  hideRecovery,
}: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [issue, setIssue] = useState<"different" | "match" | "length">();
  const description = useId();
  const others = data.sessions.filter((s) => !s.current);
  const expiry = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-GB", {
    dateStyle: "medium",
    timeStyle: "medium",
  });
  const signOut = t(
    "Changing your password signs out every session and cancels your recovery code. Save your workspace code. If two-step verification is on, use a fresh authenticator code at your next sign-in. Generate a new recovery code afterwards.",
    "Đổi mật khẩu sẽ đăng xuất mọi phiên và hủy mã khôi phục. Hãy lưu mã không gian. Nếu đã bật xác thực hai bước, bạn cần mã mới từ ứng dụng xác thực ở lần đăng nhập tiếp theo. Sau đó hãy tạo lại mã khôi phục.",
  );
  const lengthHint = t(
    "Use a unique demo password. Enter at least 12 characters excluding outer spaces and at most 128 characters in total.",
    "Dùng mật khẩu riêng cho bản thử. Nhập ít nhất 12 ký tự sau khi bỏ khoảng trắng hai đầu, tối đa 128 ký tự tính cả khoảng trắng.",
  );
  const problems = {
    length: lengthHint,
    different: t(
      "Choose a different password.",
      "Hãy chọn mật khẩu khác mật khẩu hiện tại.",
    ),
    match: t("Passwords do not match.", "Mật khẩu xác nhận không khớp."),
  };
  function change(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get("currentPassword") ?? "");
    const newPassword = String(values.get("newPassword") ?? "");
    if (newPassword !== values.get("confirmation")) return setIssue("match");
    if (newPassword === currentPassword) return setIssue("different");
    if (
      [newPassword, currentPassword].some(
        (value) => value.trim().length < 12 || value.length > 128,
      )
    )
      return setIssue("length");
    if (
      !window.confirm(
        signOut + "\n\n" + t("Change password now?", "Đổi mật khẩu ngay?"),
      )
    )
      return;
    form.reset();
    void send("changePassword", {
      currentPassword,
      newPassword,
      ...(data.totpEnabled ? { otp: values.get("otp") } : {}),
    });
  }
  return (
    <div className="ws-stack ws-account">
      <section className="panel ws-box ws-stack">
        <h2>{t("Active sessions", "Phiên đang hoạt động")}</h2>
        <small>
          {t(
            "These are your sessions in this workspace. Times use your device’s time zone. Compare the short codes across devices to identify each session.",
            "Đây là các phiên của bạn trong không gian này. Thời gian theo múi giờ thiết bị. Đối chiếu mã ngắn giữa các thiết bị để nhận biết từng phiên.",
          )}
        </small>
        <ul>
          {data.sessions.map((session) => {
            const handle = session.id.slice(0, 8);
            const date = new Date(session.expires);
            return (
              <li className="ws-row" key={session.id}>
                <div>
                  <strong>
                    {session.current
                      ? t("Current session", "Phiên hiện tại")
                      : t("Other session", "Phiên khác")}
                  </strong>{" "}
                  <code>{handle}</code>
                  <small>
                    {t("Expires", "Hết hạn")} ·{" "}
                    <time dateTime={date.toISOString()}>
                      {expiry.format(date)}
                    </time>
                  </small>
                </div>
                {!session.current && (
                  <button
                    type="button"
                    className="btn ws-danger"
                    disabled={busy}
                    onClick={() => {
                      if (
                        window.confirm(
                          t(
                            `Sign out session ${handle}? This session will stay active.`,
                            `Đăng xuất phiên ${handle}? Phiên hiện tại vẫn hoạt động.`,
                          ),
                        )
                      )
                        void send("revokeSession", { id: session.id });
                    }}
                  >
                    {t("Revoke session", "Thu hồi phiên")}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {others.length ? (
          <button
            type="button"
            className="btn ws-danger"
            disabled={busy}
            onClick={() => {
              if (
                window.confirm(
                  t(
                    "Sign out all other sessions in this workspace? You will stay signed in here.",
                    "Đăng xuất tất cả phiên khác trong không gian này? Phiên hiện tại vẫn hoạt động.",
                  ),
                )
              )
                void send("revokeOthers", {});
            }}
          >
            {t("Revoke other sessions", "Thu hồi các phiên khác")}
          </button>
        ) : (
          <small>
            {t(
              "No other active sessions.",
              "Không có phiên nào khác đang hoạt động.",
            )}
          </small>
        )}
      </section>
      {data.actor.role === "owner" && data.activeInviteCount !== undefined && (
        <section className="panel ws-box ws-stack">
          <h2>
            {t("Unused invitations", "Lời mời chưa dùng")} ·{" "}
            {data.activeInviteCount}
          </h2>
          <p>
            {t(
              "Changing your password leaves invitation codes valid. Revoking unused invitations does not affect people who have already joined.",
              "Đổi mật khẩu không thu hồi mã mời. Thu hồi lời mời chưa dùng không ảnh hưởng đến những người đã tham gia.",
            )}
          </p>
          {data.activeInviteCount > 0 && (
            <button
              type="button"
              className="btn ws-danger"
              disabled={busy}
              onClick={() => {
                if (
                  window.confirm(
                    t(
                      "Revoke all unused invitations in this workspace?",
                      "Thu hồi tất cả lời mời chưa dùng trong không gian này?",
                    ),
                  )
                )
                  void send("revokeInvites", {});
              }}
            >
              {t("Revoke unused invitations", "Thu hồi lời mời chưa dùng")}
            </button>
          )}
        </section>
      )}
      {data.federated ? (
        <section className="panel ws-box ws-stack">
          <h2>{t("Organization sign-in", "Đăng nhập qua tổ chức")}</h2>
          <p>
            {t(
              "You are using a test identity set up by the operator. Contact the operator for help signing in. Revoking a Curnul session here does not sign you out of the organization’s site.",
              "Bạn đang dùng tài khoản thử nghiệm do người vận hành cấp. Hãy liên hệ họ nếu cần hỗ trợ đăng nhập. Thu hồi phiên Curnul tại đây không đăng xuất bạn khỏi trang của tổ chức.",
            )}
          </p>
        </section>
      ) : (
        <>
          <RecoverySettings
            key={data.recoveryRevision ?? "empty"}
            revision={data.recoveryRevision}
            totpEnabled={data.totpEnabled}
            vi={vi}
            expires={data.recoveryExpires}
            busy={busy}
            send={send}
            code={recoveryCode}
            hide={hideRecovery}
          />
          <TwoStep
            clockOffset={clockOffset}
            key={data.totpPendingUntil ?? 0}
            vi={vi}
            busy={busy}
            data={data}
            secret={totpSecret}
            hide={hideRecovery}
            send={send}
          />
          <section className="panel ws-box ws-stack">
            <h2>{t("Password settings", "Cài đặt mật khẩu")}</h2>
            <p className="ws-hint">{signOut}</p>
            <form
              method="post"
              className="ws-stack"
              onSubmit={change}
              onInput={() => setIssue(undefined)}
            >
              <label>
                {t("Current password", "Mật khẩu hiện tại")}
                <input
                  type="password"
                  autoComplete="current-password"
                  name="currentPassword"
                  required
                  minLength={12}
                  maxLength={128}
                />
              </label>
              <small id={description}>{lengthHint}</small>
              <label>
                {t("New password", "Mật khẩu mới")}
                <input
                  type="password"
                  autoComplete="new-password"
                  name="newPassword"
                  required
                  minLength={12}
                  maxLength={128}
                  aria-describedby={description}
                  aria-invalid={issue === "different"}
                />
              </label>
              <label>
                {t("Confirm new password", "Xác nhận mật khẩu mới")}
                <input
                  type="password"
                  autoComplete="new-password"
                  name="confirmation"
                  required
                  maxLength={128}
                  aria-invalid={issue === "match"}
                />
              </label>
              {data.totpEnabled && (
                <OtpField
                  label={t(
                    "Password change verification code",
                    "Mã xác thực để đổi mật khẩu",
                  )}
                />
              )}
              {issue && (
                <p className="ws-error" role="alert">
                  {problems[issue]}
                </p>
              )}
              <button className="btn primary" disabled={busy}>
                {t("Change password", "Đổi mật khẩu")}
              </button>
            </form>
          </section>
        </>
      )}
    </div>
  );
}
