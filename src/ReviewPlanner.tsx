import { useEffect, useMemo, useState } from "react";
import type { WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { canContribute, memberRole, ScopeName } from "./Projects";
import { suggestReviews } from "./suggestReviews";
import { covers, hasAmount, money } from "./ReviewLimits";
import "./reviewPlanner.css";

const step = 30 * 60 * 1000;
const windows = 14 * 48;
const next = () => (Math.floor(Date.now() / step) + 1) * step;
const toggle = (ids: string[], id: string) =>
  ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];

type Props = {
  vi: boolean;
  data: WorkspaceData;
  busy: boolean;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

function blank(data: WorkspaceData) {
  return { data, start: 0, ids: [] as string[], candidates: [] as string[] };
}

export default function ReviewPlanner({ vi, data, busy, send }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [draft, setDraft] = useState(() => blank(data));
  const [preview, setPreview] = useState<ReturnType<typeof suggestReviews>>();
  const [notice, setNotice] = useState<
    "refresh" | "expired" | "failed" | "saved"
  >();
  const [first, setFirst] = useState(next);
  const { start, ids, candidates } = draft;

  useEffect(() => {
    const timer = window.setTimeout(
      () => setFirst(next()),
      Math.max(0, first - Date.now() + 50),
    );
    return () => window.clearTimeout(timer);
  }, [first]);
  const { options, label } = useMemo(() => {
    const locale = vi ? "vi-VN" : "en-GB";
    const day = new Intl.DateTimeFormat(locale, {
      weekday: "short",
      day: "numeric",
      month: "short",
    });
    const time = new Intl.DateTimeFormat(locale, {
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    const label = (value: number) =>
      day.format(value) +
      " · " +
      time.format(value) +
      "–" +
      time.format(value + step);
    const options = Array.from({ length: windows }, (_, index) => {
      const value = first + index * step;
      return (
        <option key={value} value={value}>
          {label(value)}
        </option>
      );
    });
    return { options, label };
  }, [vi, first]);

  if (data.actor.role !== "owner") return null;
  // A response can replace assignments, bookings or membership even if all
  // selected item IDs still exist. Never reuse a plan across snapshots.
  if (draft.data !== data) {
    setDraft(blank(data));
    setPreview(undefined);
    if (start || ids.length) setNotice("refresh");
    else if (notice === "failed") setNotice(undefined);
  } else if (start && start < first) {
    setDraft({ ...draft, start: 0, candidates: [] });
    setPreview(undefined);
    setNotice("expired");
  }
  const update = (patch: Partial<typeof draft>) => {
    setPreview(undefined);
    setNotice(undefined);
    setDraft({ ...draft, ...patch });
  };
  const project = (item: Item) =>
    data.projects.find((p) => p.id === item.projectId);
  const pending = data.items.filter(
    (item) =>
      item.state === "pending" &&
      !item.assignedReviewer &&
      canContribute(data.members.find((m) => m.id === item.authorId)?.role) &&
      (!item.projectId ||
        item.authorId === data.actor.id ||
        canContribute(memberRole(project(item), item.authorId))),
  );
  const selected = pending.filter((item) => ids.includes(item.id));
  const people = data.members.filter(
    (m) =>
      (m.role === "member" || m.role === "reviewer") &&
      (m.role === "reviewer" ||
        data.projects.some((p) => memberRole(p, m.id) === "reviewer")),
  );
  const availableRoles = new Map(people.map((m) => [m.id, m]));
  const eligible = (item: Item, id: string) =>
    id !== item.authorId &&
    id !== item.appeal?.priorReviewerId &&
    availableRoles.has(id) &&
    covers(project(item), item, id, start + step) &&
    (item.projectId
      ? memberRole(project(item), id)
      : availableRoles.get(id)?.role) === "reviewer";
  const occupied = data.slots
    .filter((slot) => Math.abs(slot.start - start) < step)
    .map((slot) => slot.reviewer);
  const roles = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const missing = selected.length - (preview?.length ?? 0);
  const ready =
    start &&
    ids.length &&
    ids.length === selected.length &&
    ids.length <= 12 &&
    notice !== "failed";
  const validTime = () => {
    if (start > Date.now() && start <= Date.now() + windows * step) return true;
    setFirst(next());
    update({ start: 0, candidates: [] });
    setNotice("expired");
    return false;
  };
  const confirm = async () => {
    if (busy || !ready || !preview || missing || !validTime()) return;
    const entries = preview.map(({ item, reviewer }) => ({
      id: item.id,
      reviewer,
      start,
      version: item.version,
      revision: item.history.length,
    }));
    setPreview(undefined);
    const saved = await send("planReviews", { entries });
    if (saved) setDraft(blank(data));
    setNotice(saved ? "saved" : "failed");
  };
  const notices = {
    refresh: t(
      "Workspace refreshed. Select the window and people again.",
      "Dữ liệu đã cập nhật. Chọn lại giờ, phiếu và người duyệt.",
    ),
    expired: t(
      "This window has started. Choose a later time.",
      "Khung giờ đã bắt đầu. Hãy chọn giờ khác.",
    ),
    failed: t(
      "Booking unconfirmed. Refresh and check the schedule before retrying.",
      "Chưa xác nhận được lịch. Hãy tải lại và kiểm tra lịch trước khi thử lại.",
    ),
    saved: t(
      "Assignments and bookings saved. See Contributions for details.",
      "Đã phân công và giữ lịch. Xem chi tiết ở mục Đóng góp.",
    ),
  };
  return (
    <section className="panel ws-box ws-stack ws-planner">
      <h2>{t("Schedule a review round", "Xếp lịch cho một lượt duyệt")}</h2>
      <p>
        {t(
          "Choose one 30-minute window in the next 14 days. Each reviewer can take one contribution. Confirm availability yourself before selecting names.",
          "Chọn một khung 30 phút trong 14 ngày tới. Mỗi người duyệt một phiếu. Hãy hỏi xem họ có thể tham gia trước khi chọn tên.",
        )}
      </p>
      {notice && (
        <p role="status" className="ws-hint">
          {notices[notice]}
        </p>
      )}
      {!pending.length ? (
        <p>
          {t(
            "No pending contributions available for assignment.",
            "Không có phiếu chờ duyệt đủ điều kiện phân công.",
          )}
        </p>
      ) : (
        <>
          <label>
            {t("Review window", "Khung giờ duyệt")}
            <select
              aria-label={t("Review window", "Khung giờ duyệt")}
              value={start || ""}
              onChange={(event) =>
                update({ start: Number(event.target.value), candidates: [] })
              }
            >
              <option value="">{t("Choose a time", "Chọn giờ")}</option>
              {options}
            </select>
          </label>
          <small>
            {t("Device time", "Giờ trên thiết bị")} ·{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.{" "}
            {t(
              "A different time clears availability.",
              "Đổi giờ sẽ xóa danh sách người có thể tham gia.",
            )}
          </small>
          <div className="ws-planner-columns">
            <fieldset>
              <legend>
                {t("Unassigned", "Chưa phân công")} · {ids.length}/12
              </legend>
              <div className="ws-planner-list">
                {pending.map((item) => {
                  const controlled = project(item)?.controlled;
                  const needsAmount = controlled && !hasAmount(item.amount);
                  const noLimit =
                    controlled &&
                    start &&
                    !people.some((m) => eligible(item, m.id));
                  return (
                    <label key={item.id}>
                      <input
                        type="checkbox"
                        aria-label={t("Select ", "Chọn ") + item.title}
                        checked={ids.includes(item.id)}
                        disabled={
                          needsAmount ||
                          (ids.length >= 12 && !ids.includes(item.id))
                        }
                        onChange={() => {
                          const nextIds = toggle(ids, item.id);
                          const chosen = pending.filter((row) =>
                            nextIds.includes(row.id),
                          );
                          update({
                            ids: nextIds,
                            candidates: candidates.filter(
                              (id) =>
                                !chosen.some(
                                  (row) => row.appeal?.priorReviewerId === id,
                                ) || chosen.some((row) => eligible(row, id)),
                            ),
                          });
                        }}
                      />
                      <span>
                        {item.title}
                        {item.appeal && (
                          <small>
                            {t("Appeal pending", "Chờ xem xét lại")}
                          </small>
                        )}
                        {controlled && hasAmount(item.amount) && (
                          <small>{money(item.amount, vi)}</small>
                        )}
                        {needsAmount ? (
                          <small className="ws-danger">
                            {t(
                              "Set the amount in Contributions first.",
                              "Đặt số tiền trong mục Đóng góp trước.",
                            )}
                          </small>
                        ) : noLimit ? (
                          <small className="ws-danger">
                            {t(
                              "No independent reviewer has a matching limit through the end of this window.",
                              "Không có người duyệt độc lập với hạn mức phù hợp đến hết ca.",
                            )}
                          </small>
                        ) : null}
                        <small>
                          {item.author} · {roles[item.role]} · v{item.version}
                        </small>
                        <ScopeName
                          vi={vi}
                          projects={data.projects}
                          projectId={item.projectId}
                        />
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
            <fieldset>
              <legend>
                {t("Available reviewers", "Người có thể duyệt")} ·{" "}
                {candidates.length}
              </legend>
              <div className="ws-planner-list">
                {!people.length && (
                  <small>
                    {t(
                      "Add reviewers in Members or Projects first.",
                      "Hãy thêm người duyệt ở mục Thành viên hoặc Dự án.",
                    )}
                  </small>
                )}
                {people.map((person) => {
                  const booked = occupied.includes(person.id);
                  const count = selected.filter((item) =>
                    eligible(item, person.id),
                  ).length;
                  return (
                    <label key={person.id}>
                      <input
                        aria-label={
                          t("Available ", "Có thể duyệt ") + person.name
                        }
                        type="checkbox"
                        disabled={
                          !start ||
                          booked ||
                          (selected.length > 0 &&
                            !count &&
                            !candidates.includes(person.id))
                        }
                        checked={candidates.includes(person.id)}
                        onChange={() =>
                          update({ candidates: toggle(candidates, person.id) })
                        }
                      />
                      <span>
                        {person.name}
                        <small>
                          {!start
                            ? t("Choose a window first", "Chọn khung giờ trước")
                            : booked
                              ? t("Already booked", "Đã có lịch")
                              : t("Eligible for ", "Đủ quyền duyệt ") +
                                count +
                                "/" +
                                ids.length}
                        </small>
                      </span>
                    </label>
                  );
                })}
              </div>
            </fieldset>
          </div>
          <button
            type="button"
            className="btn"
            disabled={busy || !ready}
            onClick={() => {
              if (validTime())
                setPreview(
                  suggestReviews(
                    selected,
                    candidates,
                    eligible,
                    occupied,
                    data.items,
                  ),
                );
            }}
          >
            {t("Preview assignments", "Xem trước phân công")}
          </button>
          {preview && (
            <section className="ws-stack ws-planner-preview" aria-live="polite">
              <h3>
                {label(start)} · {preview.length}/{ids.length}
              </h3>
              <small>
                {t(
                  "Experience counts verified contributions by this person in the same role and project, or in the same workspace scope. It does not certify expertise.",
                  "Kinh nghiệm là số đóng góp đã xác minh của người này cùng vai trò và cùng dự án hoặc cùng phạm vi toàn không gian. Con số này không chứng nhận chuyên môn.",
                )}
              </small>
              {selected.map((item) => {
                const match = preview.find((link) => link.item.id === item.id);
                return (
                  <div className="ws-planner-match" key={item.id}>
                    <span>
                      <b>{item.title}</b>
                      {project(item)?.controlled && hasAmount(item.amount) && (
                        <small>{money(item.amount, vi)}</small>
                      )}
                      <small>
                        {item.author} · {roles[item.role]} · v{item.version}
                      </small>
                      <ScopeName
                        vi={vi}
                        projects={data.projects}
                        projectId={item.projectId}
                      />
                    </span>
                    {match ? (
                      <span>
                        <b>{availableRoles.get(match.reviewer)?.name}</b>
                        <small>
                          {t("Experience", "Kinh nghiệm")} · {match.experience}
                        </small>
                      </span>
                    ) : (
                      <strong className="ws-danger">
                        {t("Unmatched", "Chưa ghép")}
                      </strong>
                    )}
                  </div>
                );
              })}
              {missing ? (
                <p role="status" className="ws-danger">
                  {t(
                    `Short by ${missing}. Add eligible reviewers or select fewer contributions. No bookings made.`,
                    `Thiếu ${missing} người duyệt. Chọn thêm người đủ quyền hoặc bớt phiếu. Chưa giữ lịch.`,
                  )}
                </p>
              ) : (
                <>
                  <p>
                    {t(
                      "Confirming gives each reviewer access to the assigned contribution and books this slot. Access continues after a decision until removed or the content changes.",
                      "Khi xác nhận, mỗi người được quyền xem phiếu đã giao và được giữ lịch. Quyền xem tiếp tục sau khi duyệt cho đến khi bị gỡ hoặc nội dung thay đổi.",
                    )}
                  </p>
                  <button
                    type="button"
                    className="btn primary"
                    disabled={busy}
                    onClick={confirm}
                  >
                    {t("Confirm and book", "Xác nhận và giữ lịch")}
                  </button>
                </>
              )}
            </section>
          )}
        </>
      )}
    </section>
  );
}
