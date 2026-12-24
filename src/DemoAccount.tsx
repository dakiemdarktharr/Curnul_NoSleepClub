import { useEffect, useState, useRef } from "react";
import {
  ArrowUpRight,
  Box,
  Building2,
  ChevronLeft,
  Folder,
  Grid3X3,
  Globe2,
  House,
  LockKeyhole,
  Menu,
  Users,
  X,
} from "lucide-react";
import { Avatar, Heat } from "./Visuals";
import { roles, makeCalendar } from "./data";
import {
  demoRows,
  demoTitle,
  spaces,
  type DemoSpace,
  type SpaceId,
} from "./demoSpaces";
import SpaceDetail from "./SpaceDetail";
import "./demoAccount.css";

function enter(id?: SpaceId) {
  location.hash = id ? "demo/" + id : "demo";
}
const icon = { project: Folder, group: Users, company: Building2 };
export default function DemoAccount({
  route,
  vi,
  setVi,
}: {
  route: string;
  vi: boolean;
  setVi: (v: boolean) => void;
}) {
  const t = (a: string, b: string) => (vi ? b : a);
  const space = spaces.find((s) => route === "#demo/" + s.id);
  const [menu, toggle] = useState(false);
  const [, refresh] = useState(0);
  const burger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    window.scrollTo(0, 0);
    const sync = () => refresh((n) => n + 1);
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  useEffect(() => {
    if (!menu) return;
    const close = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        toggle(false);
        burger.current?.focus();
      }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);
  const go = (id?: SpaceId) => {
    toggle(false);
    enter(id);
  };
  const groups = [
    ["project", t("My projects", "Dự án của tôi")],
    ["group", t("Private groups", "Nhóm riêng")],
    ["company", t("Company", "Công ty")],
  ];
  return (
    <div className="shell demo-account" data-tab="home">
      {menu && (
        <button
          className="overlay"
          aria-label={t("Close menu", "Đóng menu")}
          onClick={() => toggle(false)}
        />
      )}
      <aside className={menu ? "open" : ""}>
        <button className="brand" onClick={() => go()}>
          <img src="/mark.svg" width="35" alt="" />
          Curnul
        </button>
        <nav>
          <button
            className={"nav " + (!space ? "active" : "")}
            onClick={() => go()}
          >
            <House />
            {t("My overview", "Tổng quan cá nhân")}
          </button>
          {groups.map(([kind, title]) => (
            <div key={kind}>
              <h4>{title}</h4>
              {spaces
                .filter((s) => s.kind === kind)
                .map((s) => {
                  const Icon = icon[s.kind];
                  return (
                    <button
                      key={s.id}
                      className={"nav " + (s === space ? "active" : "")}
                      onClick={() => go(s.id)}
                    >
                      <Icon style={{ color: s.color }} />
                      {s.name}
                    </button>
                  );
                })}
            </div>
          ))}
        </nav>
        <div className="sidebottom">
          <button className="profile" onClick={() => go()}>
            <Avatar person="Bình" size={34} />
            <strong>Gia Bình</strong>
            <span>Demo</span>
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button
            ref={burger}
            className="icon burger"
            aria-label="Menu"
            aria-expanded={menu}
            onClick={() => toggle(true)}
          >
            <Menu />
          </button>
          <button className="acct-back" onClick={() => go()}>
            {space ? (
              <>
                <ChevronLeft size={16} />
                Gia Bình
              </>
            ) : (
              <>
                <img src="/mark.svg" width="24" alt="" />
                {t("My spaces", "Không gian của tôi")}
              </>
            )}
          </button>
          <button className="icon locale" onClick={() => setVi(!vi)}>
            <Globe2 size={15} />
            {vi ? "EN" : "VI"}
          </button>
          <button
            className="btn join-space"
            onClick={() => {
              location.hash = "workspace";
            }}
          >
            <LockKeyhole size={15} />
            {t("Sign in", "Đăng nhập")}
          </button>
        </header>
        <div className="content">
          {space ? (
            <SpaceDetail
              space={space}
              vi={vi}
              onChange={() => refresh((n) => n + 1)}
            />
          ) : (
            <PersonalHome vi={vi} />
          )}
          <footer>
            {t(
              "Demo account · Synthetic data · Local to this browser",
              "Tài khoản demo · Dữ liệu giả lập · Lưu trên trình duyệt",
            )}
          </footer>
        </div>
      </main>
    </div>
  );
}

function PersonalHome({ vi }: { vi: boolean }) {
  const t = (a: string, b: string) => (vi ? b : a);
  const [mode, setMode] = useState<"2d" | "3d">("3d");
  const [filter, setFilter] = useState<SpaceId | "">("");
  const [date, setDate] = useState("");
  const [limit, more] = useState(6);
  const ledger = useRef<HTMLElement>(null);
  const detail = useRef<HTMLDialogElement>(null);
  const [selected, select] = useState("");
  const boards = spaces.map((space) => {
    const rows = demoRows(space.id);
    const mine = rows.filter(
      (r) => r.person === "Bình" && r.state !== "declined",
    );
    return {
      space,
      rows,
      mine,
      total: makeCalendar(mine).reduce((n, d) => n + d.count, 0),
    };
  });
  const company = boards.find((b) => b.space.kind === "company")!;
  const pending = company.rows.filter((r) => r.state === "pending").length;
  const entries = boards
    .filter((b) => !filter || b.space.id === filter)
    .flatMap(({ mine, space }) => mine.map((row) => ({ row, space })))
    .sort((a, b) => b.row.day.localeCompare(a.row.day));
  const current = entries.find(
    ({ row, space }) => space.id + row.id === selected,
  );
  useEffect(() => {
    if (!current && detail.current?.open) detail.current.close();
  }, [current]);
  const results = entries.filter((e) => !date || e.row.day === date);
  const title = (s: DemoSpace) =>
    s.kind === "group"
      ? t("Private group", "Nhóm riêng")
      : t("Personal project", "Dự án cá nhân");
  function pick(day: string) {
    setDate(day);
    more(6);
    ledger.current?.focus({ preventScroll: true });
    ledger.current?.scrollIntoView({ block: "start" });
  }
  return (
    <>
      <div className="account-title">
        <Avatar person="Bình" size={58} />
        <h1>Gia Bình</h1>
        <span>Demo</span>
      </div>
      <div className="personal-grid dash-grid">
        <section className="panel heatcard">
          <div className="between">
            <h2>{t("My contributions", "Đóng góp của tôi")}</h2>
            <div className="tools">
              <select
                aria-label={t("Filter by space", "Lọc theo không gian")}
                value={filter}
                onChange={(e) => {
                  setFilter(e.target.value as SpaceId | "");
                  setDate("");
                  more(6);
                }}
              >
                <option value="">{t("All spaces", "Mọi không gian")}</option>
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <div className="view-switch">
                {(["2d", "3d"] as const).map((m) => (
                  <button
                    key={m}
                    aria-pressed={mode === m}
                    onClick={() => setMode(m)}
                  >
                    {m === "2d" ? <Grid3X3 size={14} /> : <Box size={14} />}
                    {m.toUpperCase()}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <Heat
            rows={entries.map((e) => e.row)}
            mode={mode}
            vi={vi}
            pick={pick}
          />
        </section>
        <button className="manage-card" onClick={() => enter("company")}>
          <span className="scope-line">
            <Building2 size={18} />
            {t("Company", "Công ty")}
            <ArrowUpRight />
          </span>
          <strong>Northstar Bank</strong>
          <span className="manager-role">
            {t("Team manager", "Quản lý nhóm")}
          </span>
          <span className="account-faces">
            {company.space.members.map((p) => (
              <Avatar key={p} person={p} size={36} />
            ))}
          </span>
          <span className="manager-count">
            <b>{pending}</b>
            {t("In review", "Chờ duyệt")}
          </span>
        </button>
      </div>
      <div className="owned-spaces">
        {boards
          .filter((b) => b.space.kind !== "company")
          .map(({ space, mine, total }) => {
            const Icon = icon[space.kind];
            const months = Array.from(
              { length: 12 },
              (_, i) =>
                mine.filter((r) => Number(r.day.slice(5, 7)) === i + 1).length,
            );
            return (
              <button
                key={space.id}
                style={{ background: space.color }}
                onClick={() => enter(space.id)}
              >
                <span className="scope-line">
                  <Icon size={16} />
                  {title(space)}
                  <ArrowUpRight size={19} />
                </span>
                <strong>{space.name}</strong>
                <span className="space-total">
                  <b
                    aria-label={
                      total +
                      " " +
                      t("personal contributions", "đóng góp cá nhân")
                    }
                  >
                    {total}
                  </b>
                  {space.kind === "group" ? (
                    <span className="account-faces">
                      {space.members.map((p) => (
                        <Avatar key={p} person={p} size={30} />
                      ))}
                    </span>
                  ) : (
                    <span className="space-months" aria-hidden>
                      {months.map((n, i) => (
                        <i
                          key={i}
                          style={{
                            height:
                              Math.max(2, (n / Math.max(...months, 1)) * 100) +
                              "%",
                          }}
                        />
                      ))}
                    </span>
                  )}
                </span>
              </button>
            );
          })}
      </div>
      <section className="my-ledger" ref={ledger} tabIndex={-1}>
        <div className="between">
          <h2>
            {t("My activity", "Hoạt động của tôi")} · {results.length}
          </h2>
          {date && (
            <button className="btn" onClick={() => setDate("")}>
              {date}
              <X size={15} />
            </button>
          )}
        </div>
        {results.slice(0, limit).map(({ row, space }) => (
          <button
            key={space.id + row.id}
            className="my-entry"
            onClick={() => {
              select(space.id + row.id);
              detail.current?.showModal();
            }}
          >
            <time dateTime={row.day}>
              {row.day.slice(5).split("-").reverse().join("/")}
            </time>
            <strong>{demoTitle(row, vi)}</strong>
            <span style={{ color: space.color }}>{space.name}</span>
            <span>{roles[row.role][+vi]}</span>
            <ArrowUpRight size={16} />
          </button>
        ))}
        {!results.length && (
          <div className="empty">
            {t("No contributions", "Chưa có đóng góp")}
          </div>
        )}
        {results.length > limit && (
          <button className="link" onClick={() => more((n) => n + 12)}>
            {t("Show more", "Xem thêm")}
          </button>
        )}
      </section>
      <dialog
        onClose={() => select("")}
        ref={detail}
        aria-label={t("Activity details", "Chi tiết hoạt động")}
      >
        {current && (
          <div className="modal">
            <div className="between">
              <h2>{current.space.name}</h2>
              <button
                autoFocus
                className="icon"
                aria-label={t("Close", "Đóng")}
                onClick={() => detail.current?.close()}
              >
                <X />
              </button>
            </div>
            <h3>{demoTitle(current.row, vi)}</h3>
            <div className="tools">
              <Avatar person="Bình" />
              Gia Bình · {roles[current.row.role][+vi]}
            </div>
            <time>{current.row.day}</time>
            <strong>
              {
                {
                  personal: t("Personal", "Cá nhân"),
                  pending: t("In review", "Chờ duyệt"),
                  verified: t("Verified", "Đã xác minh"),
                  changes: t("Changes requested", "Cần sửa"),
                  declined: t("Declined", "Đã từ chối"),
                }[current.row.state]
              }
            </strong>
            <button
              className="btn primary"
              onClick={() => enter(current.space.id)}
            >
              {t("Open", "Mở")} {current.space.name}
              <ArrowUpRight size={16} />
            </button>
          </div>
        )}
      </dialog>
    </>
  );
}
