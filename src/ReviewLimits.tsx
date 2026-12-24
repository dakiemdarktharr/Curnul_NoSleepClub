import { useEffect, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import type { Actor, Item, WorkRole } from "../shared/work";
import "./reviewLimits.css";

type Project = WorkspaceData["projects"][number];
type Authority = NonNullable<Project["authorities"]>[number];
type Send = (
  action: string,
  fields: Record<string, unknown>,
) => Promise<boolean>;

export function hasAmount(amount?: number): amount is number {
  return (
    typeof amount === "number" && Number.isSafeInteger(amount) && amount > 0
  );
}

export function covers(
  project: Project | undefined,
  item: Item,
  uid: string,
  until = 0,
  asOf = Date.now(),
) {
  if (!item.projectId) return true;
  if (!project) return false;
  if (!project.controlled) return true;
  const { amount } = item;
  return (
    hasAmount(amount) &&
    !!project.authorities?.some(
      (a) =>
        a.uid === uid &&
        a.role === item.role &&
        a.limit >= amount &&
        a.expires > asOf &&
        a.expires >= until,
    )
  );
}

// Keep buttons and expiry badges current even when the tab stays open.
export function useLimitExpiry(projects: Project[]) {
  const [tick, setTick] = useState(0);
  let next = Infinity;
  const now = Date.now();
  for (const project of projects)
    for (const a of project.authorities ?? [])
      if (a.expires > now) next = Math.min(next, a.expires);
  useEffect(() => {
    if (!Number.isFinite(next)) return;
    const timer = window.setTimeout(
      () => setTick((value) => value + 1),
      Math.max(0, Math.min(next - Date.now() + 1, 2_000_000_000)),
    );
    return () => window.clearTimeout(timer);
  }, [next, tick]);
}

export const money = (amount: number, vi: boolean) =>
  amount.toLocaleString(vi ? "vi-VN" : "en-GB") + " VND";
const days365 = 365 * 24 * 60 * 60 * 1000;
const localMinute = (ms: number) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
function roles(vi: boolean): Record<WorkRole, string> {
  return vi
    ? {
        detect: "Phát hiện",
        write: "Viết",
        test: "Kiểm thử",
        approve: "Phê duyệt",
      }
    : {
        detect: "Detected",
        write: "Wrote",
        test: "Tested",
        approve: "Approved",
      };
}

function AmountInput({
  vi,
  label,
  name,
  initial,
}: {
  vi: boolean;
  label: string;
  name: string;
  initial?: number;
}) {
  const [value, setValue] = useState(initial?.toString() ?? "");
  const valid = /^[1-9]\d*$/.test(value) && hasAmount(Number(value));
  return (
    <label>
      {label}
      <input
        aria-label={label}
        name={name}
        value={value}
        type="text"
        inputMode="numeric"
        required
        pattern="[1-9][0-9]*"
        onChange={(event) => setValue(event.target.value)}
        aria-invalid={!!value && !valid}
      />
      {value && (
        <small className={valid ? "" : "ws-danger"}>
          {valid
            ? money(Number(value), vi)
            : vi
              ? "Nhập số nguyên từ 1 đến 9.007.199.254.740.991."
              : "Enter a whole number from 1 to 9,007,199,254,740,991."}
        </small>
      )}
    </label>
  );
}

export function ItemAmount({
  vi,
  item,
  editable,
  send,
}: {
  vi: boolean;
  item: Item;
  editable: boolean;
  send: Send;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  return (
    <div className="ws-limit ws-stack">
      <strong>
        {t("Simulated amount", "Số tiền giả lập")} ·{" "}
        {hasAmount(item.amount)
          ? money(item.amount, vi)
          : t("Not set", "Chưa đặt")}
      </strong>
      <small>
        {t(
          "Only an independent reviewer with a valid limit for this role and amount can decide. The owner cannot approve. Use synthetic amounts only.",
          "Chỉ người duyệt độc lập có hạn mức còn hiệu lực cho vai trò và số tiền này mới được quyết định. Chủ sở hữu không thể duyệt. Chỉ dùng số tiền giả lập.",
        )}
      </small>
      {editable && (
        <form
          className="ws-row"
          onSubmit={(event) => {
            event.preventDefault();
            const amount = Number(
              new FormData(event.currentTarget).get("amount"),
            );
            if (hasAmount(amount) && amount !== item.amount)
              void send("setAmount", {
                id: item.id,
                version: item.version,
                revision: item.history.length,
                amount,
              });
          }}
        >
          <AmountInput
            vi={vi}
            label={t("Amount (VND)", "Số tiền (VND)")}
            name="amount"
            initial={item.amount}
          />
          <button className="btn">{t("Save amount", "Lưu số tiền")}</button>
        </form>
      )}
    </div>
  );
}

export function LimitSummary({
  vi,
  authority,
}: {
  vi: boolean;
  authority: Authority;
}) {
  const expired = authority.expires <= Date.now();
  const date = new Date(authority.expires);
  return (
    <span className={expired ? "ws-danger" : ""}>
      {roles(vi)[authority.role]} · {money(authority.limit, vi)} ·{" "}
      {expired ? (vi ? "Đã hết hạn" : "Expired") : vi ? "Hết hạn" : "Expires"}{" "}
      <time dateTime={date.toISOString()}>
        {date.toLocaleString(vi ? "vi-VN" : "en-GB")}
      </time>
    </span>
  );
}

export function ReviewLimits({
  project,
  vi,
  people,
  send,
}: {
  project: Project;
  vi: boolean;
  people: Actor[];
  send: Send;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const names = roles(vi);
  const warning = t(
    "Changing or revoking a limit clears affected assignments and bookings.",
    "Đổi hoặc thu hồi hạn mức sẽ gỡ phân công và hủy lịch liên quan.",
  );
  const [dateError, setDateError] = useState(false);
  const save = ({ uid, role, limit, expires }: Authority) => {
    const person = people.find((m) => m.id === uid);
    if (!person || !Object.hasOwn(names, role)) return;
    const change = limit
      ? t("Save review limit", "Lưu hạn mức duyệt") +
        " · " +
        money(limit, vi) +
        " · " +
        new Date(expires).toLocaleString(vi ? "vi-VN" : "en-GB")
      : t("Revoke review limit", "Thu hồi hạn mức duyệt");
    if (
      window.confirm(
        [project.name, person.name + " · " + names[role], change, warning].join(
          "\n",
        ),
      )
    )
      void send("setAuthority", {
        projectId: project.id,
        revision: project.revision,
        uid,
        role,
        limit,
        expires,
      });
  };
  return (
    <section className="ws-limit ws-stack">
      <h3>{t("Review limits", "Hạn mức duyệt")}</h3>
      <small>
        {t(
          "Set one synthetic VND limit per reviewer and contribution role. Use local time within the next 365 days. The limit must cover the entire review window.",
          "Đặt một hạn mức VND giả lập cho từng người duyệt và vai trò đóng góp. Chọn giờ địa phương trong 365 ngày tới. Hạn mức phải còn hiệu lực đến hết ca duyệt.",
        )}{" "}
        {warning}
      </small>
      {project.authorities?.map((a) => (
        <div className="ws-row ws-limit-entry" key={a.uid + a.role}>
          <div>
            <b>
              {people.find((p) => p.id === a.uid)?.name ??
                t("Former reviewer", "Người duyệt cũ")}
            </b>
            <br />
            <LimitSummary vi={vi} authority={a} />
          </div>
          <button
            className="btn ws-danger"
            type="button"
            onClick={() => save({ ...a, limit: 0, expires: 0 })}
          >
            {t("Revoke review limit", "Thu hồi hạn mức duyệt")}
          </button>
        </div>
      ))}
      {!people.length ? (
        <p>
          {t(
            "Add a project reviewer first.",
            "Hãy thêm người duyệt cho dự án trước.",
          )}
        </p>
      ) : (
        <form
          className="ws-limit-form"
          onSubmit={(event) => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const limit = Number(fields.get("limit"));
            const expires = new Date(String(fields.get("expires"))).getTime();
            const now = Date.now();
            if (
              !Number.isFinite(expires) ||
              expires <= now ||
              expires > now + days365
            )
              return setDateError(true);
            if (hasAmount(limit))
              save({
                uid: String(fields.get("uid")),
                role: fields.get("role") as WorkRole,
                limit,
                expires,
              });
          }}
        >
          <label>
            {t("Reviewer for limit", "Người duyệt nhận hạn mức")}
            <select
              name="uid"
              required
              defaultValue=""
              aria-label={t("Reviewer for limit", "Người duyệt nhận hạn mức")}
            >
              <option value="">
                {t("Choose a reviewer", "Chọn người duyệt")}
              </option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t(
              "Contribution role for limit",
              "Vai trò đóng góp áp dụng hạn mức",
            )}
            <select
              name="role"
              required
              defaultValue=""
              aria-label={t(
                "Contribution role for limit",
                "Vai trò đóng góp áp dụng hạn mức",
              )}
            >
              <option value="">{t("Choose a role", "Chọn vai trò")}</option>
              {Object.entries(names).map(([key, name]) => (
                <option key={key} value={key}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <AmountInput
            vi={vi}
            name="limit"
            label={t("Review limit (VND)", "Hạn mức duyệt (VND)")}
          />
          <label>
            {t("Limit expires", "Hạn mức hết hạn")}
            <input
              type="datetime-local"
              name="expires"
              min={localMinute(Date.now() + 60000)}
              max={localMinute(Date.now() + days365)}
              required
              onChange={() => setDateError(false)}
            />
          </label>
          {dateError && (
            <small className="ws-danger" role="alert">
              {t(
                "Choose a future time within 365 days.",
                "Chọn thời gian trong 365 ngày tới.",
              )}
            </small>
          )}
          <button className="btn primary">
            {t("Save review limit", "Lưu hạn mức duyệt")}
          </button>
        </form>
      )}
    </section>
  );
}
