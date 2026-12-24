import { useId, useState } from "react";
import { privacyFindings, type PrivacyKind } from "../shared/privacy";

export const categories: Record<PrivacyKind, [string, string]> = {
  email: ["email address", "địa chỉ email"],
  phone: ["phone number", "số điện thoại"],
  identifier: ["personal identifier", "mã định danh cá nhân"],
  secret: ["password or secret", "mật khẩu hoặc khóa bí mật"],
  privateLink: ["private link", "liên kết riêng tư"],
  confidential: ["confidential information", "thông tin mật"],
};

export function BlockedCredential({ vi }: { vi: boolean }) {
  return (
    <small className="ws-error" role="status">
      {vi
        ? "Tên hiển thị có thể chứa dữ liệu nhạy cảm. Không thể chia sẻ hoặc tải chứng nhận liên quan."
        : "A display name may contain sensitive information. Affected credentials cannot be shared or downloaded."}
    </small>
  );
}

export function PrivacyWarning({
  vi,
  id,
  findings,
  rows,
}: {
  vi: boolean;
  id: string;
  findings: PrivacyKind[];
  rows?: number[];
}) {
  return (
    <small
      id={id}
      data-privacy=""
      role="status"
      aria-atomic="true"
      className={findings.length ? "ws-error" : undefined}
      hidden={!findings.length}
    >
      {findings.length > 0 && (
        <>
          {vi
            ? "Hãy bỏ dữ liệu nhạy cảm trước khi gửi"
            : "Remove sensitive content before sending"}
          {" · "}
          {findings.map((k) => categories[k][vi ? 1 : 0]).join(", ")}
          {rows?.length
            ? " · " + (vi ? "Dòng " : "Rows ") + rows.join(", ")
            : null}
        </>
      )}
    </small>
  );
}

type FieldProps = {
  vi: boolean;
  label: string;
  name: string;
  maxLength: number;
  minLength?: number;
  placeholder?: string;
  defaultValue?: string;
  autoComplete?: string;
  multiline?: boolean;
  preventEnter?: boolean;
};

export function PrivacyField({
  vi,
  label,
  multiline,
  preventEnter,
  ...props
}: FieldProps) {
  const id = useId();
  const [findings, setFindings] = useState(() =>
    privacyFindings(props.defaultValue ?? ""),
  );
  const field = {
    ...props,
    required: true,
    "data-check-privacy": "",
    "aria-invalid": !!findings.length,
    "aria-describedby": id,
    onInput: (event: React.FormEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setFindings(privacyFindings(event.currentTarget.value)),
  };
  return (
    <div className="ws-privacy-field">
      <label>
        {label}
        {multiline ? (
          <textarea {...field} rows={3} />
        ) : (
          <input
            {...field}
            onKeyDown={(e) => {
              if (preventEnter && e.key === "Enter") e.preventDefault();
            }}
          />
        )}
      </label>
      <PrivacyWarning vi={vi} id={id} findings={findings} />
    </div>
  );
}

// Recheck the actual submitted values, including autofill and formNoValidate.
export function safeToSend(form: HTMLFormElement) {
  const fields = form.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    "[data-check-privacy]",
  );
  for (const field of fields) {
    if (privacyFindings(field.value).length) {
      field.dispatchEvent(new Event("input", { bubbles: true }));
      field.focus();
      return false;
    }
  }
  return true;
}
