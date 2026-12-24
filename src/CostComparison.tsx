import { useState } from "react";
import {
  costFields,
  type CostScenario,
  type CostSnapshot,
  type CostField,
  type CostSide,
} from "../shared/costScenario";
import { compareCosts } from "../shared/costMath";
import "./costComparison.css";

const sides = ["curnul", "combined"] as const;
const example: CostScenario = {
  cases: 300,
  hourly: 120000,
  curnul: {
    license: 1800000,
    setup: 1000000,
    operations: 400000,
    api: 250000,
    reviewHours: 70,
    correctionHours: 18,
    maintenanceHours: 8,
    remaining: 1200000,
  },
  combined: {
    license: 1400000,
    setup: 600000,
    operations: 300000,
    api: 200000,
    reviewHours: 76,
    correctionHours: 20,
    maintenanceHours: 10,
    remaining: 900000,
  },
};
type Draft = { base: number; values: Record<string, string>; example: boolean };
function draftFrom(base: number, scenario?: CostScenario): Draft {
  const values: Record<string, string> = {
    cases: String(scenario?.cases ?? ""),
    hourly: String(scenario?.hourly ?? ""),
  };
  for (const side of sides)
    for (const key of costFields)
      values[side + "." + key] = String(scenario?.[side][key] ?? "");
  return { base, values, example: scenario === example };
}
function range(key: string) {
  return key === "cases" || key === "hourly"
    ? [1, 1e7]
    : [0, key.endsWith("Hours") ? 1e6 : 1e12];
}
function valid(key: string, value: string) {
  const [min, max] = range(key);
  return (
    value === "" ||
    (/^\d+$/.test(value) && Number(value) >= min && Number(value) <= max)
  );
}

export default function CostComparison({
  vi,
  history,
  busy,
  save,
}: {
  vi: boolean;
  history: CostSnapshot[];
  busy: boolean;
  save: (scenario: CostScenario, revision: number) => Promise<boolean>;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const locale = vi ? "vi-VN" : "en-US";
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 2 });
  const number = (value: number | null) => {
    if (value === null) return t("Unknown", "Chưa rõ");
    if (value > 0 && value < 0.01) return "<" + fmt.format(0.01);
    return fmt.format(value);
  };
  const revisions = [...history].sort((a, b) => b.revision - a.revision);
  const latest = revisions[0];
  const revision = latest?.revision ?? 0;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const current = draft ?? draftFrom(revision, latest?.scenario);
  const { values, base } = current;
  const stale = base !== revision;
  const locked = busy || saving;
  const parse = (key: string) =>
    values[key] && valid(key, values[key]) ? Number(values[key]) : null;
  const readSide = (side: string) =>
    Object.fromEntries(
      costFields.map((field) => [field, parse(side + "." + field)]),
    ) as CostSide;
  const scenario = {
    cases: parse("cases"),
    hourly: parse("hourly"),
    curnul: readSide("curnul"),
    combined: readSide("combined"),
  };
  const invalid = Object.entries(values).some(
    ([key, value]) => !valid(key, value),
  );
  const enough =
    scenario.cases !== null &&
    sides.every((side) =>
      costFields.some((key) => scenario[side][key] !== null),
    );
  const saved = draftFrom(revision, latest?.scenario).values;
  const changed = Object.keys(saved).filter((key) => {
    const raw = values[key];
    return (
      !valid(key, raw) || (raw === "" ? "" : String(Number(raw))) !== saved[key]
    );
  });
  const canSave =
    !!draft && !locked && !stale && !invalid && enough && changed.length > 0;
  const result = compareCosts(scenario);
  function hasSubtotal(side: CostSide) {
    return costFields.some(
      (field) =>
        field !== "remaining" &&
        side[field] !== null &&
        (!field.endsWith("Hours") || scenario.hourly !== null),
    );
  }
  const labels: Record<CostField, string> = {
    license: t("License", "Bản quyền"),
    setup: t("Setup", "Thiết lập"),
    operations: t("Operations", "Vận hành"),
    api: "API",
    reviewHours: t("Review hours", "Giờ duyệt"),
    correctionHours: t("Correction hours", "Giờ sửa"),
    maintenanceHours: t("Maintenance hours", "Giờ bảo trì"),
    remaining: t("Remaining obligations", "Cam kết sau kỳ"),
  };
  const names = {
    curnul: "Curnul",
    combined: t("Combined tools", "Bộ công cụ"),
  };
  function edit(next: Draft) {
    setDraft(next);
  }
  function input(key: string, label: string) {
    const [min, max] = range(key);
    const bad = !valid(key, values[key]);
    return (
      <input
        type="text"
        inputMode="numeric"
        autoComplete="off"
        aria-label={label}
        aria-invalid={bad}
        title={label + " · " + fmt.format(min) + "–" + fmt.format(max)}
        placeholder="—"
        value={values[key]}
        disabled={saving}
        onChange={(e) =>
          edit({ ...current, values: { ...values, [key]: e.target.value } })
        }
      />
    );
  }
  async function submit() {
    if (!canSave) return;
    setSaving(true);
    try {
      if (await save(scenario, base)) setDraft(null);
    } finally {
      setSaving(false);
    }
  }
  const peak =
    result.curnul.total !== null && result.combined.total !== null
      ? Math.max(result.curnul.total, result.combined.total)
      : null;
  const rows = [
    ["known", t("Known subtotal", "Tạm tính")],
    ["labor", t("Labor", "Nhân công")],
    ["total", t("90-day total", "Tổng 90 ngày")],
    ["perCase", t("Per case", "Mỗi hồ sơ")],
    ["committed", t("With obligations", "Gồm cam kết")],
  ] as const;
  const cases = t("Cases in 90 days", "Số hồ sơ trong 90 ngày"),
    hourly = t("Hourly rate (VND)", "Đơn giá giờ (VND)");
  function fieldName(key: string) {
    if (key === "cases") return cases;
    if (key === "hourly") return hourly;
    const [side, field] = key.split(".");
    return (
      names[side as keyof typeof names] + " · " + labels[field as CostField]
    );
  }
  return (
    <div className="ws-stack cost-compare">
      <section className="panel ws-box ws-stack">
        <div className="ws-row">
          <h2>{t("90-day cost comparison", "So sánh chi phí 90 ngày")}</h2>
          <button
            className="btn"
            type="button"
            disabled={saving}
            onClick={() => edit(draftFrom(base, example))}
          >
            {t("Load synthetic example", "Nạp ví dụ giả lập")}
          </button>
        </div>
        {!invalid && (
          <>
            <h3>{t("Combined tools minus Curnul", "Bộ công cụ trừ Curnul")}</h3>
            <dl className="cc-summary" aria-live="polite">
              <div>
                <dt>{t("90 days · VND", "90 ngày · VND")}</dt>
                <dd>{number(result.difference)}</dd>
              </div>
              <div>
                <dt>{t("With obligations · VND", "Gồm cam kết · VND")}</dt>
                <dd>{number(result.committedDifference)}</dd>
              </div>
              <div>
                <dt>{t("Break-even hours", "Số giờ hòa vốn")}</dt>
                <dd>{number(result.breakEvenHours)}</dd>
              </div>
            </dl>
            {peak !== null && peak > 0 && (
              <div className="cc-chart" aria-hidden="true">
                <strong>{t("90-day total · VND", "Tổng 90 ngày · VND")}</strong>
                <span className="cc-key">
                  <span>{t("Solid · Labor", "Màu đặc · Nhân công")}</span>
                  <span>{t("Striped · Fees", "Kẻ sọc · Chi phí khác")}</span>
                </span>
                {sides.map((side) => (
                  <div key={side}>
                    <span>{names[side]}</span>
                    <div>
                      <i
                        style={{
                          width: (100 * (result[side].total ?? 0)) / peak + "%",
                        }}
                      >
                        <span
                          style={{
                            width:
                              (100 * (result[side].labor ?? 0)) /
                                (result[side].total || 1) +
                              "%",
                          }}
                        />
                      </i>
                    </div>
                    <b>{number(result[side].total)}</b>
                  </div>
                ))}
              </div>
            )}
          </>
        )}
        <details className="cc-help">
          <summary>
            {t(
              "Synthetic data · Calculation rules",
              "Dữ liệu giả lập · Cách tính",
            )}
          </summary>
          <p>
            {t(
              "Synthetic estimates only. Leave unknown values blank. Enter 0 only for a confirmed zero.",
              "Chỉ dùng dữ liệu giả lập. Để trống nếu chưa biết. Chỉ nhập 0 khi đã xác nhận giá trị bằng 0.",
            )}
          </p>
          <p>
            {t(
              "Enter 90-day amounts in VND and active hours only. Exclude labor from operating costs and waiting from hours. Enter later obligations separately.",
              "Nhập số tiền 90 ngày bằng VND và số giờ thực làm. Loại nhân công khỏi chi phí vận hành và giờ chờ khỏi giờ làm. Ghi riêng cam kết sau kỳ.",
            )}
          </p>
          <p>
            {t(
              "Break-even hours are the hours Curnul would need to save to cover any extra nonlabor cost within 90 days. Later obligations are excluded.",
              "Số giờ hòa vốn là số giờ Curnul cần tiết kiệm để bù chi phí tăng thêm ngoài nhân công trong 90 ngày. Phép tính này loại trừ cam kết sau kỳ.",
            )}
          </p>
        </details>
        {current.example && (
          <strong role="status">
            {t("Draft based on synthetic data", "Bản nháp từ dữ liệu giả lập")}
          </strong>
        )}
        <div className="cc-base">
          <label>
            {cases}
            {input("cases", cases)}
          </label>
          <label>
            {hourly}
            {input("hourly", hourly)}
          </label>
        </div>
        <table aria-label={t("Cost inputs", "Thông số chi phí")}>
          <thead>
            <tr>
              <th scope="col">{t("Input", "Khoản mục")}</th>
              {sides.map((side) => (
                <th key={side} scope="col">
                  {names[side]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {costFields.map((field) => (
              <tr
                key={field}
                className={
                  field === "remaining" || field === "reviewHours"
                    ? "cc-section"
                    : undefined
                }
              >
                <th scope="row">{labels[field]}</th>
                {sides.map((side) => (
                  <td key={side}>
                    {input(
                      side + "." + field,
                      names[side] + " · " + labels[field],
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {invalid ? (
          <p role="alert">
            {t(
              "Use whole numbers without separators. Cases and hourly rate must be 1–10,000,000, hours 0–1,000,000 and VND amounts 0–1,000,000,000,000.",
              "Nhập số nguyên không có dấu phân cách. Số hồ sơ và đơn giá giờ từ 1 đến 10 triệu, số giờ từ 0 đến 1 triệu, số tiền từ 0 đến 1 nghìn tỷ VND.",
            )}
          </p>
        ) : (
          !enough && (
            <p>
              {t(
                "To save, enter the case count and at least one value on each side.",
                "Để lưu, nhập số hồ sơ và ít nhất một giá trị mỗi bên.",
              )}
            </p>
          )
        )}
        {draft && latest && !changed.length && (
          <p role="status">
            {t("Matches saved revision ", "Trùng với phiên bản đã lưu ")}
            {revision}
          </p>
        )}
        {stale && changed.length > 0 && (
          <div role="alert" className="ws-stack">
            <p>
              {t(
                "A newer revision is available. Keep your draft against the latest revision or load a saved version below.",
                "Đã có phiên bản mới. Giữ bản nháp để lưu tiếp sau phiên bản mới nhất hoặc nạp một phiên bản bên dưới.",
              )}
            </p>
            <table
              aria-label={t("Revision differences", "Khác biệt giữa hai bản")}
            >
              <thead>
                <tr>
                  <th scope="col">{t("Field", "Khoản mục")}</th>
                  <th scope="col">
                    {t("Saved", "Đã lưu")} · {revision}
                  </th>
                  <th scope="col">{t("Draft", "Bản nháp")}</th>
                </tr>
              </thead>
              <tbody>
                {changed.map((key) => (
                  <tr key={key}>
                    <th scope="row">{fieldName(key)}</th>
                    <td>
                      {number(saved[key] === "" ? null : Number(saved[key]))}
                    </td>
                    <td>
                      {valid(key, values[key])
                        ? number(parse(key))
                        : t("Invalid", "Không hợp lệ")}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <button
              className="btn"
              type="button"
              disabled={locked}
              onClick={() => edit({ ...current, base: revision })}
            >
              {t("Keep draft", "Giữ bản nháp")}
            </button>
          </div>
        )}
        <div className="ws-row">
          <button
            type="button"
            className="btn primary"
            disabled={!canSave}
            onClick={submit}
          >
            {t("Save scenario", "Lưu kịch bản")}
          </button>
          {draft && (
            <button
              className="btn"
              type="button"
              disabled={saving}
              onClick={() => {
                setDraft(null);
              }}
            >
              {t("Discard draft", "Bỏ bản nháp")}
            </button>
          )}
        </div>
      </section>
      {!invalid && (
        <section className="panel ws-box ws-stack">
          <h2>{t("Estimated costs", "Chi phí ước tính")} · VND</h2>
          <table className="cc-results">
            <thead>
              <tr>
                <th scope="col">VND</th>
                {sides.map((side) => (
                  <th key={side} scope="col">
                    {names[side]}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map(([key, label]) => (
                <tr key={key}>
                  <th scope="row">{label}</th>
                  {sides.map((side) => (
                    <td key={side}>
                      {number(
                        key === "known" && !hasSubtotal(scenario[side])
                          ? null
                          : result[side][key],
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}
      {!!revisions.length && (
        <section className="panel ws-box ws-stack">
          <h2>
            {t("Saved revisions · last 12", "Lịch sử · 12 phiên bản gần nhất")}
          </h2>
          {revisions.map((row) => (
            <div key={row.revision} className="ws-row cc-version">
              <time dateTime={row.savedAt}>
                {new Date(row.savedAt).toLocaleString(locale)}
              </time>
              <button
                className="btn"
                type="button"
                disabled={saving}
                onClick={() => edit(draftFrom(revision, row.scenario))}
              >
                {t("Load revision ", "Nạp phiên bản ") + row.revision}
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
