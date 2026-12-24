import { useEffect, useRef, useState, type FormEvent } from "react";
import { OtpField } from "./TwoStep";

type Props = {
  vi: boolean;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

function valid(value: string) {
  return value.trim().length >= 12 && value.length <= 128;
}

export function RecoverySettings({
  vi,
  busy,
  send,
  expires,
  revision,
  code,
  hide,
  totpEnabled,
}: Props & {
  totpEnabled: boolean;
  expires?: number;
  revision?: string;
  code: string;
  hide: () => void;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [invalid, setInvalid] = useState(false);
  // The device clock can be ahead. Always confirm a server-reported code.
  const active = expires ? new Date(expires) : undefined;
  const expected = { expectedRecovery: revision };
  const cancelsSetup = t(
    "Any unfinished two-step setup will be cancelled.",
    "Thiết lập xác thực hai bước chưa hoàn tất sẽ bị hủy.",
  );
  function generate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const values = new FormData(form);
    const currentPassword = String(values.get("currentPassword") ?? "");
    if (busy) return;
    if (!valid(currentPassword)) return setInvalid(true);
    if (
      active &&
      !window.confirm(
        t(
          "Replace your current recovery code? It will stop working immediately.",
          "Thay mã khôi phục hiện tại? Mã cũ sẽ hết hiệu lực ngay.",
        ) + (totpEnabled ? "" : "\n" + cancelsSetup),
      )
    )
      return;
    form.reset();
    void send("issueRecovery", {
      ...expected,
      currentPassword,
      ...(totpEnabled ? { otp: values.get("otp") } : {}),
    });
  }
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Account recovery", "Khôi phục tài khoản")}</h2>
      <p>
        {t(
          "Generate a single-use code before you lose access. It expires in 30 days and replaces any previous code. Store it securely, separate from your password and workspace code.",
          "Tạo mã dùng một lần trước khi bạn mất quyền truy cập. Mã có hiệu lực 30 ngày và thay thế mã cũ. Hãy cất mã ở nơi an toàn, tách riêng khỏi mật khẩu và mã không gian.",
        )}
      </p>
      {active && (
        <small>
          {t("Recovery code expires", "Mã khôi phục hết hạn")} ·{" "}
          <time dateTime={active.toISOString()}>
            {active.toLocaleString(vi ? "vi-VN" : "en-GB")}
          </time>
        </small>
      )}
      {code ? (
        <div className="ws-hint ws-stack">
          <strong>
            {t(
              "Save this code now. You cannot view it again after hiding, refreshing or leaving this tab.",
              "Hãy lưu mã ngay. Bạn không thể xem lại sau khi ẩn, tải lại hoặc rời thẻ này.",
            )}
          </strong>
          <code
            className="ws-recovery-secret"
            aria-label={t(
              "One-time recovery code",
              "Mã khôi phục dùng một lần",
            )}
          >
            {code}
          </code>
          <button type="button" className="btn" onClick={hide}>
            {t("Hide recovery code", "Ẩn mã khôi phục")}
          </button>
        </div>
      ) : (
        <form
          method="post"
          className="ws-stack"
          onSubmit={generate}
          onInput={() => setInvalid(false)}
        >
          <label>
            {t("Password for recovery code", "Mật khẩu để tạo mã khôi phục")}
            <input
              type="password"
              required
              autoComplete="current-password"
              name="currentPassword"
              minLength={12}
              maxLength={128}
              aria-invalid={invalid}
            />
          </label>
          {totpEnabled && (
            <OtpField
              label={t(
                "Recovery verification code",
                "Mã xác thực để tạo mã khôi phục",
              )}
            />
          )}
          {invalid && (
            <p role="alert" className="ws-error">
              {t(
                "Check your current password.",
                "Hãy kiểm tra mật khẩu hiện tại.",
              )}
            </p>
          )}
          <button className="btn primary" disabled={busy}>
            {t("Generate recovery code", "Tạo mã khôi phục")}
          </button>
        </form>
      )}
      {active && totpEnabled && (
        <small>
          {t(
            "You can replace the code while two-step verification is on. To revoke it without a replacement, disable two-step verification first.",
            "Bạn có thể thay mã khi xác thực hai bước đang bật. Để thu hồi mà không tạo mã mới, hãy tắt xác thực hai bước trước.",
          )}
        </small>
      )}
      {active && !totpEnabled && (
        <button
          className="btn ws-danger"
          type="button"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                t(
                  "Revoke the recovery code? You will need to generate a new one to recover your account.",
                  "Thu hồi mã khôi phục? Bạn sẽ cần tạo mã mới để khôi phục tài khoản.",
                ) +
                  "\n" +
                  cancelsSetup,
              )
            )
              void send("revokeRecovery", expected);
          }}
        >
          {t("Revoke recovery code", "Thu hồi mã khôi phục")}
        </button>
      )}
    </section>
  );
}

export function RecoverForm({ vi, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [issue, setIssue] = useState<"length" | "match" | "code">();
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    function clearSecrets() {
      const form = ref.current;
      if (form)
        for (const field of form.querySelectorAll<HTMLInputElement>(
          'input[type="password"]',
        ))
          field.value = "";
      setIssue(undefined);
    }
    function onVisibility() {
      if (document.hidden) clearSecrets();
    }
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", clearSecrets);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", clearSecrets);
    };
  }, []);
  function reset(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const newPassword = String(fields.get("newPassword") ?? "");
    const recoveryCode = String(fields.get("recoveryCode") ?? "");
    if (newPassword !== fields.get("confirmation")) return setIssue("match");
    if (!valid(newPassword)) return setIssue("length");
    if (newPassword.trim().toLowerCase() === recoveryCode.trim().toLowerCase())
      return setIssue("code");
    if (
      !window.confirm(
        t(
          "Use this code to reset your password and sign out all sessions?",
          "Dùng mã này để đặt lại mật khẩu và đăng xuất tất cả phiên?",
        ),
      )
    )
      return;
    for (const field of form.querySelectorAll<HTMLInputElement>(
      'input[type="password"]',
    ))
      field.value = "";
    void send("recover", {
      code: String(fields.get("code")).toLowerCase(),
      name: fields.get("name"),
      recoveryCode,
      newPassword,
    });
  }
  return (
    <form
      className="ws-stack ws-recover"
      ref={ref}
      method="post"
      autoComplete="off"
      onSubmit={reset}
      onInput={() => setIssue(undefined)}
    >
      <p className="ws-hint">
        {t(
          "Resetting uses your recovery code and signs out every session. If two-step verification is on, it stays on. Use a fresh authenticator code at your next sign-in. Generate a new recovery code afterwards.",
          "Đặt lại mật khẩu sẽ dùng hết mã khôi phục và đăng xuất mọi phiên. Nếu đã bật xác thực hai bước, bạn vẫn cần mã mới từ ứng dụng xác thực khi đăng nhập lại. Sau đó hãy tạo lại mã khôi phục.",
        )}
      </p>
      <label>
        {t("Workspace code", "Mã không gian")}
        <input
          required
          name="code"
          pattern="[0-9a-fA-F]{20}"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <label>
        {t("Display name", "Tên hiển thị")}
        <input required name="name" minLength={2} maxLength={50} />
      </label>
      <label>
        {t("Recovery code", "Mã khôi phục")}
        <input
          type="password"
          required
          name="recoveryCode"
          pattern="[0-9a-f]{64}"
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
        />
      </label>
      <small>
        {t(
          "Enter all 64 characters using digits and lowercase letters a–f.",
          "Nhập đủ 64 ký tự gồm chữ số và chữ thường a–f.",
        )}
      </small>
      <label>
        {t("New password", "Mật khẩu mới")}
        <input
          type="password"
          name="newPassword"
          aria-invalid={issue === "code" || issue === "length"}
          autoComplete="new-password"
          minLength={12}
          maxLength={128}
          required
        />
      </label>
      <small>
        {t(
          "Choose a password different from your previous password and recovery code. Use 12–128 characters. Leading and trailing spaces do not count toward the minimum.",
          "Chọn mật khẩu khác mật khẩu cũ và mã khôi phục. Dùng 12–128 ký tự. Khoảng trắng hai đầu không được tính vào độ dài tối thiểu.",
        )}
      </small>
      <label>
        {t("Confirm new password", "Xác nhận mật khẩu mới")}
        <input
          type="password"
          name="confirmation"
          autoComplete="new-password"
          maxLength={128}
          required
        />
      </label>
      {issue && (
        <p className="ws-error" role="alert">
          {issue === "code"
            ? t(
                "Choose a password different from the recovery code.",
                "Hãy chọn mật khẩu khác mã khôi phục.",
              )
            : issue === "match"
              ? t("Passwords do not match.", "Mật khẩu xác nhận không khớp.")
              : t("Check password length.", "Hãy kiểm tra độ dài mật khẩu.")}
        </p>
      )}
      <button className="btn primary" disabled={busy}>
        {t("Reset password", "Đặt lại mật khẩu")}
      </button>
    </form>
  );
}
