import { useLayoutEffect, useEffect, useMemo, useState } from "react";
import { confirmManual } from "./Availability";
import { fresh, permits } from "../shared/availability";
import type { WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { canContribute, memberRole, ScopeName } from "./Projects";
import type { searchReviews } from "./suggestReviews";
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
  reveal: (id: string) => void;
  send: (action: string, fields: Record<string, unknown>) => Promise<boolean>;
};

function blank(data: WorkspaceData) {
  return {
    data,
    start: 0,
    declared: {} as Record<string, number>,
    ids: [] as string[],
    candidates: [] as string[],
  };
}

export default function ReviewPlanner({ vi, data, busy, send, reveal }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [draft, setDraft] = useState(() => blank(data));
  type Result = ReturnType<typeof searchReviews>;
  const [result, setPreview] = useState<
    Result | "running" | "timeout" | "invalid"
  >();
  const preview = typeof result === "object" ? result : undefined;
  const [job, setJob] = useState<object>();
  useLayoutEffect(() => {
    if (!job) return;
    let worker: Worker;
    try {
      worker = new Worker(new URL("./review.worker.ts", import.meta.url), {
        type: "module",
      });
    } catch {
      setPreview("timeout");
      setJob(undefined);
      return;
    }
    const stop = () => {
      worker.terminate();
      setPreview("timeout");
      setJob(undefined);
    };
    const timer = window.setTimeout(stop, 10000);
    worker.onerror = worker.onmessageerror = stop;
    worker.onmessage = ({ data }: MessageEvent<Result>) => {
      // Both UI budgets are positive, so a real cutoff always visited an edge.
      setPreview(!data.complete && !data.examined ? "invalid" : data);
      setJob(undefined);
    };
    worker.postMessage(job);
    return () => {
      window.clearTimeout(timer);
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
    };
  }, [job]);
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
    setJob(undefined);
    setPreview(undefined);
    if (start || ids.length) setNotice("refresh");
    else if (notice === "failed") setNotice(undefined);
  } else if (start && start < first) {
    setDraft({ ...draft, start: 0, candidates: [] });
    setJob(undefined);
    setPreview(undefined);
    setNotice("expired");
  }
  const update = (patch: Partial<typeof draft>) => {
    setJob(undefined);
    setPreview(undefined);
    setNotice(undefined);
    setDraft({ ...draft, ...patch });
  };
  const project = (item: Item) =>
    data.projects.find((p) => p.id === item.projectId);
  const blockedIds = new Set(
    data.dependencies?.filter((d) => d.blocked).map((d) => d.id),
  );
  const waiting = data.items.filter(
    (item) => item.state === "pending" && blockedIds.has(item.id),
  );
  const pending = data.items.filter(
    (item) =>
      item.state === "pending" &&
      !blockedIds.has(item.id) &&
      !item.assignedReviewer &&
      !data.pairs?.some((p) => p.item === item.id) &&
      canContribute(data.members.find((m) => m.id === item.authorId)?.role) &&
      (!item.projectId ||
        item.authorId === data.actor.id ||
        canContribute(memberRole(project(item), item.authorId))),
  );
  const selected = pending.filter((item) => ids.includes(item.id));
  const people = data.members.filter(
    (m) =>
      !data.suspendedReviewerIds?.includes(m.id) &&
      (m.role === "member" || m.role === "reviewer") &&
      (m.role === "reviewer" ||
        data.projects.some((p) => memberRole(p, m.id) === "reviewer")),
  );
  const availableRoles = new Map(people.map((m) => [m.id, m]));
  const eligible = (item: Item, id: string, at = start) =>
    id !== item.authorId &&
    id !== item.appeal?.priorReviewerId &&
    id !== item.appealExcluded &&
    availableRoles.has(id) &&
    covers(project(item), item, id, at + step) &&
    (item.projectId
      ? memberRole(project(item), id)
      : availableRoles.get(id)?.role) === "reviewer";
  const availability = new Map(data.availability?.map((row) => [row.uid, row]));
  const canBook = (id: string) =>
    permits(availability.get(id), start, Date.now());
  const offers = new Map<number, number>();
  for (const row of availability.values()) {
    if (
      row.manual ||
      !availableRoles.has(row.uid) ||
      !fresh(row.checkedAt, Date.now())
    )
      continue;
    for (const at of row.starts) {
      if (
        at < first ||
        data.slots.some(
          (s) =>
            s.start === at &&
            (s.reviewer === row.uid || s.secondary === row.uid),
        )
      )
        continue;
      if (
        selected.length &&
        !selected.some((item) => eligible(item, row.uid, at))
      )
        continue;
      offers.set(at, (offers.get(at) ?? 0) + 1);
    }
  }
  const nextOffers = [...offers].sort(([a], [b]) => a - b).slice(0, 3);
  const occupied = data.slots
    .filter((slot) => Math.abs(slot.start - start) < step)
    .flatMap((slot) =>
      slot.secondary ? [slot.reviewer, slot.secondary] : [slot.reviewer],
    );
  const roles = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const missing = selected.length - (preview?.links.length ?? 0);
  const ready =
    start &&
    candidates.length &&
    candidates.every(canBook) &&
    ids.length &&
    ids.length === selected.length &&
    ids.length <= 12 &&
    notice !== "failed";
  const validTime = () => {
    if (
      start > Date.now() &&
      start <= Date.now() + windows * step &&
      candidates.every(canBook)
    )
      return true;
    setFirst(next());
    update({ start: 0, candidates: [] });
    setNotice("expired");
    return false;
  };
  function search(full: boolean) {
    if (busy || job || !ready || !validTime()) return;

    const minimal = (item: Item): Item => ({
      ...item,
      author: "",
      title: "",
      source: "",
      evidence: "",
      reviewer: "",
      note: "",
      history: [],
    });

    setPreview("running");
    setJob({
      items: selected.map(minimal),
      candidates,
      occupied,
      allowed: new Map(
        selected.map((item) => [
          item.id,
          new Set(candidates.filter((id) => eligible(item, id))),
        ]),
      ),
      history: data.items
        .filter((item) => item.state === "verified")
        .map(minimal),
      budget: full ? Number.MAX_SAFE_INTEGER : 8192,
    });
  }
  const confirm = async () => {
    if (busy || !ready || !preview || missing || !validTime()) return;
    const manualNames = preview.links
      .filter((link) => availability.get(link.reviewer)?.manual)
      .map((link) => availableRoles.get(link.reviewer)!.name);
    if (!confirmManual(vi, manualNames, start) || !validTime()) return;
    const entries = preview.links.map(({ item: match, reviewer }) => {
      const item = selected.find((i) => i.id === match.id)!;
      const row = availability.get(reviewer);
      return {
        ...(row?.manual ? { manualRevision: row.revision } : {}),
        id: item.id,
        reviewer,
        start,
        version: item.version,
        revision: item.history.length,
      };
    });
    setJob(undefined);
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
      "Slots held. Check Contributions for reviewer replies.",
      "Đã giữ ca. Xem phản hồi của người duyệt ở mục Đóng góp.",
    ),
  };
  return (
    <section className="panel ws-box ws-stack ws-planner">
      <h2>{t("Schedule a review round", "Xếp lịch cho một lượt duyệt")}</h2>
      <div className="planner-counts">
        <div>
          {t("Unassigned pool", "Chờ phân công")}
          <strong>{pending.length}</strong>
        </div>
        <div>
          {t("Prerequisites pending", "Chờ điều kiện")}
          <strong>{waiting.length}</strong>
        </div>
        <div>
          {t("Slots held", "Ca đã giữ")}
          <strong>{data.slots.length}</strong>
        </div>
      </div>
      {waiting.length > 0 && (
        <details className="planner-wait">
          <summary>
            {t("Check prerequisites", "Kiểm tra điều kiện")} · {waiting.length}
          </summary>
          <div>
            {waiting.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => reveal(item.id)}
              >
                <span>{item.title}</span>
                <span>{item.id.slice(-6)} ↗</span>
              </button>
            ))}
          </div>
        </details>
      )}
      {notice && (
        <p role="status" className="ws-hint">
          {notices[notice]}
        </p>
      )}
      {!pending.length ? (
        waiting.length ? null : (
          <p>
            {t(
              "No pending contributions available for assignment.",
              "Không có phiếu chờ duyệt đủ điều kiện phân công.",
            )}
          </p>
        )
      ) : (
        <>
          {nextOffers.length > 0 && (
            <>
              <b>{t("Next reviewer offers", "Ca người duyệt đã mở")}</b>
              <div className="av-offers">
                {nextOffers.map(([at, count]) => (
                  <button
                    type="button"
                    key={at}
                    aria-pressed={start === at}
                    onClick={() => update({ start: at, candidates: [] })}
                  >
                    <span>{label(at)}</span>
                    <strong>{count}</strong>{" "}
                    {t(count === 1 ? "reviewer" : "reviewers", "người duyệt")}
                  </button>
                ))}
              </div>
            </>
          )}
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
            {t("1 review per person · 30 min", "1 phiếu mỗi người · 30 phút")} ·{" "}
            {t("Device time", "Giờ trên thiết bị")} ·{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone}.{" "}
            {t(
              "Confirm unshared hours directly. Changing the time clears selected reviewers.",
              "Hỏi trực tiếp nếu chưa có giờ rảnh. Đổi giờ sẽ bỏ chọn người duyệt.",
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
                              "No current limit covers this window. Check reviewer access and recheck dates in Projects.",
                              "Chưa có hạn mức phù hợp đến hết ca. Kiểm tra quyền và mốc đối chiếu trong Dự án.",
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
                  const declared = availability.get(person.id);
                  const blocked = !canBook(person.id);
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
                          blocked ||
                          (selected.length > 0 &&
                            !count &&
                            !candidates.includes(person.id))
                        }
                        checked={candidates.includes(person.id)}
                        onChange={() =>
                          update({
                            candidates: toggle(candidates, person.id),
                            declared: {
                              ...draft.declared,
                              [person.id]: Date.now(),
                            },
                          })
                        }
                      />
                      <span>
                        {person.name}
                        <small>
                          {!start
                            ? t("Choose a window first", "Chọn khung giờ trước")
                            : booked
                              ? t("Already booked", "Đã có lịch")
                              : declared?.manual
                                ? t("Confirm directly", "Hỏi trực tiếp")
                                : declared &&
                                    !fresh(declared.checkedAt, Date.now())
                                  ? t(
                                      "Needs reconfirmation",
                                      "Cần xác nhận lại",
                                    )
                                  : blocked
                                    ? t("Slot not offered", "Không mở ca này")
                                    : (declared
                                        ? t("Offered · ", "Đã mở ca · ")
                                        : "") +
                                      t("Eligible for ", "Đủ quyền duyệt ") +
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
            disabled={busy || !ready || !!job}
            onClick={() => search(false)}
          >
            {t("Preview assignments", "Xem trước phân công")}
          </button>
          {result === "invalid" && (
            <p role="status">
              {t(
                "Incomplete inputs. Refresh and reselect.",
                "Thiếu dữ liệu. Tải lại và chọn lại.",
              )}
            </p>
          )}
          {result === "running" && (
            <p role="status">{t("Matching…", "Đang ghép phiếu…")}</p>
          )}
          {result === "timeout" && (
            <p role="status">
              {t(
                "Search interrupted. No conclusion yet.",
                "Tìm kiếm bị gián đoạn. Chưa thể kết luận.",
              )}
            </p>
          )}
          {(result === "timeout" || (preview && !preview.complete)) && (
            <button
              type="button"
              className="btn"
              disabled={busy || !ready}
              onClick={() => search(true)}
            >
              {t("Run full search", "Tìm lại toàn bộ")}
            </button>
          )}
          {preview && (
            <section className="ws-stack ws-planner-preview" aria-live="polite">
              <h3>
                {label(start)} · {preview.links.length}/{ids.length}
              </h3>
              <div className="match-meter" aria-hidden="true">
                {selected.map((item) => (
                  <span
                    key={item.id}
                    className={
                      preview.links.some((link) => link.item.id === item.id)
                        ? "paired"
                        : ""
                    }
                  />
                ))}
              </div>
              <strong role="status">
                {preview.complete
                  ? missing
                    ? t(
                        `At most ${preview.links.length} of ${ids.length} can be paired in this selection.`,
                        `Ghép được tối đa ${preview.links.length}/${ids.length} phiếu với nhóm và ca đã chọn.`,
                      )
                    : t(
                        "Full match · Experience check complete",
                        "Đã ghép đủ · Đã tối ưu số cặp có kinh nghiệm",
                      )
                  : missing
                    ? t(
                        "Search limit reached. A full match may still exist.",
                        "Đã chạm giới hạn tìm kiếm. Vẫn có thể có cách ghép đủ.",
                      )
                    : t(
                        "Full match · Experience coverage may improve",
                        "Đã ghép đủ · Có thể còn cách ghép sát kinh nghiệm hơn",
                      )}
              </strong>
              <small>
                {t(
                  "Pairs with matching verified work",
                  "Cặp có đóng góp tương ứng đã xác minh",
                )}{" "}
                ·{" "}
                {preview.links.length
                  ? preview.links.filter((link) => link.experience > 0).length +
                    "/" +
                    preview.links.length
                  : "—"}
              </small>
              {selected.map((item) => {
                const match = preview.links.find(
                  (link) => link.item.id === item.id,
                );
                const row = match && availability.get(match.reviewer);
                const declared = row?.manual ? undefined : row;
                const grant =
                  match &&
                  project(item)?.authorities?.find(
                    (a) => a.uid === match.reviewer && a.role === item.role,
                  );
                const stamp = (value: number) =>
                  new Date(value).toLocaleString(vi ? "vi-VN" : "en-GB");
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
                          {declared
                            ? t("Confirmed by reviewer", "Người duyệt xác nhận")
                            : t("Availability marked", "Đánh dấu rảnh")}{" "}
                          ·{" "}
                          {stamp(
                            declared?.checkedAt ??
                              draft.declared[match.reviewer],
                          )}
                        </small>
                        {grant?.checkedAt && (
                          <small>
                            {t("Limit checked", "Đối chiếu hạn mức")} ·{" "}
                            {stamp(grant.checkedAt)}
                          </small>
                        )}
                        <small>
                          {t("Experience", "Kinh nghiệm")} · {match.experience}
                        </small>
                      </span>
                    ) : (
                      <strong className="ws-danger">
                        {preview.complete
                          ? t("Unmatched", "Chưa ghép")
                          : t("Open", "Còn trống")}
                      </strong>
                    )}
                  </div>
                );
              })}
              {missing ? (
                preview.complete && (
                  <p className="ws-danger">
                    {t(
                      "Add eligible reviewers or select fewer contributions.",
                      "Chọn thêm người đủ quyền hoặc bớt phiếu.",
                    )}
                  </p>
                )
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
