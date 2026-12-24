import { useEffect, useRef, useState, type FormEvent } from "react";
import type { WorkspaceData } from "../shared/session";

export function OtpField({
  label,
  optional = false,
}: {
  label: string;
  optional?: boolean;
}) {
  return (
    <label>
      {label}
      <input
        type="text"
        name="otp"
        inputMode="numeric"
        autoComplete="one-time-code"
        pattern="[0-9]{6}"
        maxLength={6}
        required={!optional}
        placeholder="000000"
      />
    </label>
  );
}

export function LoginFactor({ vi }: { vi: boolean }) {
  const [backup, setBackup] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const t = (en: string, vn: string) => (vi ? vn : en);
  useEffect(() => {
    function wipe() {
      const field = ref.current?.querySelector<HTMLInputElement>(
        "[name=recoveryCode],[name=otp]",
      );
      if (field) field.value = "";
    }
    const hide = () => {
      if (document.hidden) wipe();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("pagehide", wipe);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("pagehide", wipe);
    };
  }, []);
  return (
    <div className="ws-stack ws-login-factor" ref={ref}>
      {backup ? (
        <>
          <label>
            {t("Login recovery code", "Mã khôi phục để đăng nhập")}
            <input
              type="password"
              name="recoveryCode"
              pattern="[0-9a-f]{64}"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              required
            />
          </label>
          <small>
            {t(
              "Lost your authenticator? Enter your password and an unexpired 64-character recovery code. Signing in uses the code once, disables two-step verification and ends all other sessions.",
              "Mất ứng dụng xác thực? Nhập mật khẩu và mã khôi phục 64 ký tự còn hạn. Đăng nhập sẽ dùng hết mã, tắt xác thực hai bước và đăng xuất mọi phiên khác.",
            )}
          </small>
        </>
      ) : (
        <>
          <OtpField
            optional
            label={t("Authenticator code", "Mã từ ứng dụng xác thực")}
          />
          <small>
            {t(
              "Only required if two-step verification is on. Enter a fresh six-digit code.",
              "Chỉ cần khi đã bật xác thực hai bước. Nhập mã mới gồm 6 chữ số.",
            )}
          </small>
        </>
      )}
      <label className="ws-backup-toggle">
        <input
          type="checkbox"
          checked={backup}
          onChange={(event) => setBackup(event.target.checked)}
        />
        {t("Use recovery code instead", "Dùng mã khôi phục thay thế")}
      </label>
    </div>
  );
}

type Props = {
  clockOffset: number;
  vi: boolean;
  busy: boolean;
  data: WorkspaceData;
  secret: string;
  hide: () => void;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

export function TwoStep({
  vi,
  busy,
  data,
  secret,
  hide,
  send,
  clockOffset,
}: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const {
    totpEnabled: enabled,
    totpAvailable: available,
    recoveryExpires,
  } = data;
  const [replacing, setReplacing] = useState(false);
  const pendingUntil = Math.min(
    data.totpPendingUntil ?? 0,
    recoveryExpires ?? 0,
  );
  const [invalid, setInvalid] = useState(false);
  const [deviceNow, setNow] = useState(Date.now);
  const now = deviceNow + clockOffset;
  const active = !!recoveryExpires && recoveryExpires > now;
  useEffect(() => {
    if (!pendingUntil) return;
    const timer = window.setTimeout(
      () => {
        hide();
        setNow(Date.now());
      },
      Math.max(0, pendingUntil - (Date.now() + clockOffset) + 50),
    );
    return () => window.clearTimeout(timer);
  }, [pendingUntil, hide, clockOffset]);
  useEffect(() => {
    setNow(Date.now());
    if (!recoveryExpires || recoveryExpires <= Date.now() + clockOffset) return;
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, [recoveryExpires, clockOffset]);
  const pending = !enabled && pendingUntil > now;
  const verifying = pending && !replacing;
  const action = enabled
    ? "disableTotp"
    : verifying
      ? "confirmTotp"
      : "beginTotp";
  const label = enabled
    ? t("Disable two-step verification", "Tắt xác thực hai bước")
    : verifying
      ? t("Enable two-step verification", "Bật xác thực hai bước")
      : t("Start setup", "Bắt đầu thiết lập");
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    if (!verifying && String(fields.currentPassword).trim().length < 12)
      return setInvalid(true);
    if (
      action !== "beginTotp" &&
      !window.confirm(
        label +
          "? " +
          t(
            "All other sessions will be signed out.",
            "Mọi phiên khác sẽ bị đăng xuất.",
          ),
      )
    )
      return;
    form.reset();
    void send(action, fields);
  }
  return (
    <section className="panel ws-box ws-stack">
      <div className="ws-row">
        <h2>{t("Two-step verification", "Xác thực hai bước")}</h2>
        <span className="ws-project-name">
          {enabled ? t("Enabled", "Đã bật") : t("Off", "Chưa bật")}
        </span>
      </div>
      <p>
        {t(
          "Keep your password and authenticator safe. A single-use recovery code can replace either one, but losing both prevents self-service recovery.",
          "Hãy giữ an toàn mật khẩu và ứng dụng xác thực. Mã khôi phục dùng một lần chỉ thay thế được một trong hai. Nếu mất cả hai, bạn không thể tự khôi phục.",
        )}
      </p>
      {enabled && active && (
        <p className="ws-hint">
          {t(
            "Replace your recovery code before it expires on ",
            "Hãy tạo mã khôi phục thay thế trước khi hết hạn vào ",
          )}
          <time dateTime={new Date(recoveryExpires).toISOString()}>
            {new Date(recoveryExpires).toLocaleString(vi ? "vi-VN" : "en-GB")}
          </time>
          .
        </p>
      )}
      {!active && (
        <p className="ws-hint">
          {enabled
            ? t(
                "No active backup. Generate a new recovery code now while you have your authenticator.",
                "Không có mã dự phòng còn hạn. Hãy tạo mã khôi phục mới ngay khi bạn còn ứng dụng xác thực.",
              )
            : t(
                "Generate and save an active recovery code before setting up two-step verification.",
                "Hãy tạo và lưu mã khôi phục còn hạn trước khi thiết lập xác thực hai bước.",
              )}
        </p>
      )}
      {!available ? (
        <p>
          {t(
            "Authenticator setup is unavailable on this server.",
            "Máy chủ chưa hỗ trợ thiết lập ứng dụng xác thực.",
          )}
        </p>
      ) : (
        (enabled || active) && (
          <>
            {verifying && (
              <>
                {secret && (
                  <div className="ws-stack ws-hint">
                    <strong>
                      {t(
                        "Enter this key manually in your authenticator app. It appears only once.",
                        "Nhập thủ công khóa này vào ứng dụng xác thực. Khóa chỉ hiện một lần.",
                      )}
                    </strong>
                    <code
                      aria-label={t(
                        "Authenticator setup key",
                        "Khóa thiết lập ứng dụng xác thực",
                      )}
                      className="ws-recovery-secret"
                    >
                      {secret}
                    </code>
                    <small>
                      {t(
                        "Time based (TOTP) · Base32 · SHA-1 · 6 digits · 30 seconds",
                        "Theo thời gian (TOTP) · Base32 · SHA-1 · 6 chữ số · 30 giây",
                      )}
                    </small>
                    <button type="button" className="btn" onClick={hide}>
                      {t("Hide setup key", "Ẩn khóa thiết lập")}
                    </button>
                  </div>
                )}
                <small>
                  {t(
                    "Enter the app’s code within 10 minutes. Enabling signs out all other sessions. Confirm by ",
                    "Nhập mã từ ứng dụng trong vòng 10 phút. Khi bật, các phiên khác sẽ đăng xuất. Hạn xác nhận là ",
                  )}
                  <time dateTime={new Date(pendingUntil).toISOString()}>
                    {new Date(pendingUntil).toLocaleString(
                      vi ? "vi-VN" : "en-GB",
                    )}
                  </time>
                  .
                </small>
              </>
            )}
            {pending && replacing && (
              <p className="ws-hint">
                {t(
                  "The previous setup key remains pending until it expires or you enter your password and start setup again.",
                  "Khóa cũ vẫn chờ xác nhận cho đến khi hết hạn hoặc khi bạn nhập mật khẩu và bắt đầu thiết lập lại.",
                )}
              </p>
            )}
            <form
              className="ws-stack"
              method="post"
              key={action}
              onSubmit={submit}
              onInput={() => setInvalid(false)}
            >
              {!verifying && (
                <label>
                  {enabled
                    ? t(
                        "Password to disable two-step verification",
                        "Mật khẩu để tắt xác thực hai bước",
                      )
                    : t(
                        "Password for two-step verification",
                        "Mật khẩu để thiết lập xác thực hai bước",
                      )}
                  <input
                    type="password"
                    name="currentPassword"
                    minLength={12}
                    maxLength={128}
                    required
                    autoComplete="current-password"
                  />
                </label>
              )}
              {verifying && (
                <OtpField
                  label={t("Setup verification code", "Mã xác nhận thiết lập")}
                />
              )}
              {enabled && (
                <OtpField
                  label={t(
                    "Disable verification code",
                    "Mã xác nhận tắt xác thực",
                  )}
                />
              )}
              {invalid && (
                <p className="ws-error" role="alert">
                  {t(
                    "Check your current password.",
                    "Hãy kiểm tra mật khẩu hiện tại.",
                  )}
                </p>
              )}
              <button
                className={enabled ? "btn ws-danger" : "btn primary"}
                disabled={busy}
              >
                {label}
              </button>
              {pending && (
                <button
                  className="btn"
                  type="button"
                  onClick={() => {
                    hide();
                    setReplacing(!replacing);
                    setInvalid(false);
                  }}
                >
                  {replacing
                    ? t("Return to verification", "Quay lại xác nhận")
                    : t("Replace setup key", "Thay khóa thiết lập")}
                </button>
              )}
            </form>
          </>
        )
      )}
    </section>
  );
}
