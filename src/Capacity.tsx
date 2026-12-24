import { useState } from "react";
import { CalendarClock } from "lucide-react";
import { plan, samplePlan, type Scenario } from "./planning";

export default function Capacity({ vi }: { vi: boolean }) {
  const t = (a: string, b: string) => (vi ? b : a);
  const [choice, select] = useState<Scenario>("same");
  const names: Record<Scenario, string> = {
    same: t("Overlapping steps", "Hai bước trùng giờ"),
    adjacent: t("Staggered steps", "Hai bước nối tiếp"),
    backup: t("Add a backup", "Thêm người dự phòng"),
    mixed: t("Different roster versions", "Hai phiên bản danh sách"),
    missing: t("Missing page 2", "Thiếu trang 2"),
    stale: t("Expired permissions data", "Dữ liệu quyền cũ"),
    cutoff: t("Interrupted search", "Tìm kiếm bị dừng"),
    reversed: t("Reverse page order", "Đảo thứ tự trang"),
  };
  const input = samplePlan(choice);
  const result = plan(input);
  const clock = (n: number | null) =>
    n === null
      ? "—"
      : new Date(n).toLocaleString(vi ? "vi-VN" : "en-GB", {
          day: "2-digit",
          month: "2-digit",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Asia/Ho_Chi_Minh",
        });
  const msg = {
    feasible: t("Both steps can be covered", "Đủ người cho cả hai bước"),
    shortage:
      t("Uncovered slots", "Số suất còn thiếu") + " · " + result.shortfall,
    incomplete: t(
      "Cannot conclude • incomplete or stale data",
      "Chưa thể kết luận • thiếu dữ liệu hoặc thông tin cũ",
    ),
    cutoff: t(
      "Cannot conclude • search stopped early",
      "Chưa thể kết luận • tìm kiếm bị dừng sớm",
    ),
  };
  return (
    <section className="labs-card">
      <h2>
        <CalendarClock />
        {t(
          "Check capacity across two reviews",
          "Kiểm tra sức chứa cho hai lượt duyệt",
        )}
      </h2>
      <p>
        {t(
          "In this separate exercise, the qualified reviewer is on page two. Compare simultaneous reviews with consecutive ones. All times are in Vietnam.",
          "Bài thử độc lập này có người đủ quyền ở trang hai. So sánh khi duyệt cùng giờ và nối tiếp. Tất cả theo giờ Việt Nam.",
        )}
      </p>
      <label>
        {t("Scenario", "Tình huống")}
        <select
          aria-label={t("Capacity scenario", "Tình huống sức chứa")}
          value={choice}
          onChange={(e) => select(e.target.value as Scenario)}
        >
          {Object.entries(names).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <div
        aria-live="polite"
        className={result.status === "feasible" ? "labs-ok" : "labs-alert"}
      >
        <b>{msg[result.status]}</b>
        {input.pages.some((page) => page.snapshot !== input.snapshot) && (
          <div>
            {t(
              "Reload all pages from one roster version.",
              "Tải lại tất cả các trang từ cùng một phiên bản danh sách.",
            )}
          </div>
        )}
      </div>
      <small>
        {t("Checked", "Đã kiểm tra")} {result.checked}/{input.totalWorkers} ·{" "}
        {t("Calendar", "Lịch")} {clock(input.updated.calendar)} ·{" "}
        {t("Authority", "Quyền")} {clock(input.updated.authority)} ·{" "}
        {t("As of", "Tính đến")} {clock(input.now)}
      </small>
      {input.steps.map((step) => (
        <div key={step.id} className="labs-line">
          <strong>
            {step.id} · {clock(step.start)} – {clock(step.end)}
          </strong>
          <span>
            {result.assignments.find((x) => x.step === step.id)?.worker ??
              (result.shortfall === null ? "—" : t("Unassigned", "Chưa xếp"))}
          </span>
        </div>
      ))}
      {result.contested.length > 0 && (
        <p>
          {t(
            "One possible schedule is shown. These steps compete for the same reviewer",
            "Đây là một cách xếp. Các bước cùng cần một người duyệt",
          )}{" "}
          · {result.contested.join(", ")}
        </p>
      )}
    </section>
  );
}
