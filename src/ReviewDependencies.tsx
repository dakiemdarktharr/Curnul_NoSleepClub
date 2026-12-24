import { useState } from "react";
import {
  ArrowRight,
  Check,
  CirclePause,
  GitBranch,
  Unlink,
} from "lucide-react";
import type { Dependency, WorkspaceData } from "../shared/session";
import type { Item } from "../shared/work";
import { dependencyPath, type dependencyIndex } from "./dependencyPath";
import "./reviewDependencies.css";

type Props = {
  vi: boolean;
  owner: boolean;
  item: Item;
  dependencies: ReadonlyMap<string, Dependency>;
  paths?: ReturnType<typeof dependencyIndex>;
  items: Map<string, Item>;
  projects: WorkspaceData["projects"];
  booking?: string;
  busy: boolean;
  reveal: (id: string) => void;
  send: (action: string, fields: Record<string, unknown>) => void;
};

export function ReviewDependencies({
  vi,
  owner,
  item,
  dependencies,
  paths,
  items,
  reveal,
  projects,
  booking,
  busy,
  send,
}: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [open, setOpen] = useState(false);
  const restricted = (
    <div className="dep-warning">
      <CirclePause size={16} aria-hidden="true" />
      {t(
        "A prerequisite needs the workspace owner’s attention.",
        "Cần chủ nhóm kiểm tra điều kiện duyệt.",
      )}
    </div>
  );
  if (!owner) return restricted;
  const info = dependencies.get(item.id);
  if (info?.missing) {
    const notice = t(
      "Remove only links to missing contributions?",
      "Chỉ gỡ liên kết tới các phiếu không còn tồn tại?",
    );
    return (
      <div className="dep-warning">
        <CirclePause size={16} aria-hidden="true" />
        {t("Missing prerequisites", "Phiếu điều kiện bị mất")} · {info.missing}
        <button
          className="btn"
          type="button"
          disabled={busy}
          onClick={() => {
            if (
              window.confirm(
                notice +
                  (booking
                    ? t(
                        " This cancels the booking.",
                        " Thao tác này hủy lịch đã giữ.",
                      )
                    : ""),
              )
            )
              send("setDependency", {
                id: item.id,
                version: item.version,
                revision: item.history.length,
                booking,
                requires: null,
                enabled: false,
              });
          }}
        >
          {t("Remove broken links", "Gỡ liên kết hỏng")}
        </button>
      </div>
    );
  }
  if (info && !info.requires) return restricted;
  if (!info && items.size < 2) return null;
  const links = info?.requires ?? [];
  const cycle = info?.cycle ?? [];
  if ([...links, ...cycle].some((id) => !items.has(id))) return restricted;
  const step = info?.blocked && !cycle.length && paths?.get(item.id);
  // Keep the list compact. Only expand long paths on the selected card.
  const compact = step && step.distance > 3 && !open;
  const path =
    step && step.distance > 1
      ? compact
        ? [item.id, step.terminal]
        : dependencyPath(item.id, dependencies, items, paths)
      : undefined;
  const complete = links.filter(
    (id) => items.get(id)?.state === "verified",
  ).length;
  const name = (i: Item) =>
    [
      i.title,
      projects.find((p) => p.id === i.projectId)?.name,
      "v" + i.version,
      i.id.slice(-6),
    ]
      .filter(Boolean)
      .join(" · ");
  const update = (requires: string, enabled: boolean) => {
    if (!items.has(requires) || requires === item.id || busy) return;
    if (
      booking &&
      !window.confirm(
        t(
          "Changing prerequisites cancels this booking. Continue?",
          "Đổi điều kiện sẽ hủy lịch duyệt đã giữ. Tiếp tục?",
        ),
      )
    )
      return;
    send("setDependency", {
      id: item.id,
      revision: item.history.length,
      version: item.version,
      requires,
      booking,
      enabled,
    });
  };
  const options =
    open && links.length < 12
      ? Array.from(items.values()).filter(
          (i) =>
            i.id !== item.id && !links.includes(i.id) && i.state !== "expired",
        )
      : [];
  return (
    <div className="dep">
      <button
        type="button"
        className="dep-header"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <GitBranch size={16} aria-hidden="true" />
        {t("Prerequisites", "Điều kiện duyệt")}
        {links.length > 0 && (
          <span className={info?.blocked ? "dep-stop" : "dep-ready"}>
            {complete}/{links.length} ·{" "}
            {info?.blocked ? t("Blocked", "Đang chờ") : t("Ready", "Đã đủ")}
          </span>
        )}
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {cycle.length > 0 && (
        <div className="dep-cycle">
          <b>{t("Dependency cycle", "Vòng phụ thuộc")}</b>
          <div>
            {cycle.map((id, index) => (
              <span key={index}>
                {index > 0 && <ArrowRight size={15} aria-hidden="true" />}
                <button
                  type="button"
                  title={name(items.get(id)!)}
                  onClick={() => reveal(id)}
                >
                  {items.get(id)!.title}
                </button>
              </span>
            ))}
          </div>
        </div>
      )}
      {path && (
        <div className="dep-path">
          <b>{t("Blocking path", "Chuỗi điều kiện đang chờ")}</b>
          <ol>
            {path.map((id, index) => (
              <li key={id}>
                {index > 0 && compact && (
                  <span>
                    {t(
                      `via ${step.distance - 1} other contributions`,
                      `qua ${step.distance - 1} phiếu khác`,
                    )}{" "}
                  </span>
                )}
                {index > 0 && <span aria-hidden="true">→ </span>}
                {items.get(id)!.title} · {id.slice(-6)}
              </li>
            ))}
          </ol>
          <button
            className="btn"
            type="button"
            onClick={() => reveal(path[path.length - 1])}
          >
            {t("Review prerequisite", "Xem phiếu cần duyệt")}
          </button>
        </div>
      )}
      {open && (
        <div className="dep-body">
          {links.map((id) => {
            const target = items.get(id)!;
            const done = target.state === "verified";
            const Icon = done ? Check : CirclePause;
            return (
              <div key={id} className="dep-link">
                <Icon
                  size={16}
                  aria-label={
                    done
                      ? t("Verified", "Đã xác minh")
                      : t("Waiting", "Đang chờ")
                  }
                />
                <button type="button" onClick={() => reveal(id)}>
                  {name(target)}
                </button>
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  aria-label={
                    t("Remove prerequisite", "Gỡ điều kiện") +
                    " · " +
                    name(target)
                  }
                  onClick={() => update(id, false)}
                >
                  <Unlink size={15} aria-hidden="true" />
                  {t("Remove", "Gỡ")}
                </button>
              </div>
            );
          })}
          {links.length >= 12 ? (
            <small>
              {t("Limit of 12 prerequisites reached.", "Đã đủ 12 điều kiện.")}
            </small>
          ) : options.length === 0 ? (
            !links.length && (
              <small>
                {t(
                  "No other active contributions.",
                  "Không có phiếu khác còn hiệu lực.",
                )}
              </small>
            )
          ) : (
            <form
              className="ws-row"
              key={item.history.length}
              onSubmit={(e) => {
                e.preventDefault();
                update(
                  String(new FormData(e.currentTarget).get("requires")),
                  true,
                );
              }}
            >
              <label>
                {t("Wait for", "Chờ phiếu")}
                <select required name="requires" defaultValue="">
                  <option value="" disabled>
                    {t("Choose a contribution", "Chọn đóng góp")}
                  </option>
                  {options.map((i) => (
                    <option key={i.id} value={i.id}>
                      {name(i)}
                    </option>
                  ))}
                </select>
              </label>
              <button className="btn" disabled={busy}>
                {t("Add prerequisite", "Thêm điều kiện")}
              </button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}

export function needsReviewAgain(item: Item) {
  return (
    item.state === "pending" &&
    item.history.some(
      (event) =>
        event.action === "dependencyReopen" && event.version === item.version,
    )
  );
}

export function DependencySummary({
  rows,
  items,
  vi,
  reveal,
}: {
  rows: Dependency[];
  items: Map<string, Item>;
  vi: boolean;
  reveal: (id: string) => void;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const linked = rows.filter((r) => items.has(r.id));
  if (!linked.length) return null;
  const blocked = linked.filter((d) => d.blocked);
  const ready = linked.length - blocked.length;
  const reopened = linked.filter((row) => needsReviewAgain(items.get(row.id)!));
  const witness = blocked.find((d) => d.cycle?.length);
  return (
    <section className="dep-summary">
      <div className="dep-headline">
        <b>{t("Prerequisites", "Điều kiện duyệt")}</b>
        <div
          className="dep-ring"
          aria-hidden="true"
          style={{
            background: `conic-gradient(#ff854e ${(100 * blocked.length) / linked.length}%, #d8efa0 0)`,
          }}
        >
          <i>{linked.length}</i>
        </div>
        <span>
          {t("Blocked", "Đang chờ")} <strong>{blocked.length}</strong>
        </span>
        <span>
          {t("Ready", "Đã đủ")} <strong>{ready}</strong>
        </span>
      </div>
      {reopened.length > 0 && (
        <div className="dep-jumps">
          <button type="button" onClick={() => reveal(reopened[0].id)}>
            {t("Review again", "Cần duyệt lại")} · {reopened.length} ↗
          </button>
        </div>
      )}
      {blocked.length > 0 && (
        <div className="dep-jumps">
          {witness && (
            <button type="button" onClick={() => reveal(witness.id)}>
              {t("View cycle", "Xem vòng phụ thuộc")} ↗
            </button>
          )}
          <select
            aria-label={t("Go to blocked contribution", "Đến phiếu đang chờ")}
            value=""
            onChange={(event) => reveal(event.target.value)}
          >
            <option value="" disabled>
              {t("Go to blocked contribution", "Đến phiếu đang chờ")}
            </option>
            {blocked.map((row) => (
              <option key={row.id} value={row.id}>
                {items.get(row.id)!.title} · {row.id.slice(-6)}
              </option>
            ))}
          </select>
        </div>
      )}
    </section>
  );
}

export function dependencyAudit(
  target: string,
  vi: boolean,
  items: Map<string, Item>,
) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  try {
    const { id, requires, enabled, version, revision } = JSON.parse(target);
    const label = (key: string) =>
      items.has(key)
        ? items.get(key)!.title + " · " + key.slice(-6)
        : t("Unavailable", "Không khả dụng");
    return {
      action:
        requires === null
          ? t("Broken links removed", "Đã gỡ liên kết hỏng")
          : enabled
            ? t("Prerequisite added", "Đã thêm điều kiện")
            : t("Prerequisite removed", "Đã gỡ điều kiện"),
      target:
        label(id) +
        " · v" +
        version +
        " · r" +
        revision +
        (requires ? " → " + label(requires) : ""),
    };
  } catch {
    return {
      action: t("Prerequisites changed", "Đã đổi điều kiện"),
      target: "—",
    };
  }
}
