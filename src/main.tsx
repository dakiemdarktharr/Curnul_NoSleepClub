import { privacyFindings } from "../shared/privacy";
import { WalletReader } from "./Wallet";
import Workspace from "./Workspace";
import DemoAccount from "./DemoAccount";
import { StrictMode, useState, useEffect, useRef, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import {
  Box,
  Grid3X3,
  LayoutDashboard,
  Activity,
  Layers3,
  Users,
  ClipboardCheck,
  GitCompareArrows,
  Network,
  ShieldCheck,
  Search,
  Plus,
  ArrowRight,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ChevronRight,
  X,
  Menu,
  Globe2,
  CalendarDays,
  Clock3,
  CheckCircle2,
  FileText,
  Settings2,
  Building2,
  AlertCircle,
  ChevronDown,
  RotateCcw,
  ArrowUpRight,
  LockKeyhole,
  Download,
} from "lucide-react";
import "@fontsource-variable/inter";
import {
  base,
  blank,
  team,
  topics,
  roles,
  streams,
  storageKey,
  readSaved,
  today,
  days,
  type Row,
  type State,
} from "./data";
import { people, type Person } from "./engine";
import { Avatar, Spark, Heat } from "./Visuals";
import Labs from "./Labs";
import "./style.css";
import { TeamFlow } from "./TeamFlow";
import {
  WorkMix,
  Volume,
  Bars,
  TeamBars,
  MonthlyStrip,
  monthlyCounts,
  palette,
} from "./Dashboard";
import "./dashboard.css";
import "./pulse.css";
import { ActivityPulse } from "./ActivityPulse";

const tabs = [
  "home",
  "activity",
  "reviews",
  "team",
  "change",
  "lineage",
  "coverage",
  "blockers",
  "settings",
] as const;
type Tab = (typeof tabs)[number];
function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    d.showModal();
    return () => d.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={close}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <div className="between">
          <h2>{title}</h2>
          <button className="icon" onClick={close} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
function App() {
  const [route, showWorkspace] = useState(location.hash);
  useEffect(() => {
    const update = () => showWorkspace(location.hash);
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  const [vi, setVi] = useState(() => navigator.language.startsWith("vi"));
  useEffect(() => {
    document.documentElement.lang = vi ? "vi" : "en";
  }, [vi]);
  if (route === "#wallet")
    return <WalletReader vi={vi} toggle={() => setVi(!vi)} />;
  return route === "#workspace" ? (
    <Workspace
      vi={vi}
      onDemo={() => {
        location.hash = "demo";
      }}
      toggleLanguage={() => setVi(!vi)}
    />
  ) : route === "#demo/company" ? (
    <Demo vi={vi} setVi={setVi} />
  ) : (
    <DemoAccount key={route} vi={vi} setVi={setVi} route={route} />
  );
}
function Demo({ vi, setVi }: { vi: boolean; setVi: (v: boolean) => void }) {
  const t = (a: string, b: string) => (vi ? b : a);
  const lang = vi ? 1 : 0;
  const titles = [
    t("Overview", "Tổng quan"),
    t("Activity", "Hoạt động"),
    t("Reviews", "Xét duyệt"),
    t("Team", "Thành viên"),
    t("Change analysis", "Phân tích thay đổi"),
    t("Contribution map", "Bản đồ đóng góp"),
    t("Coverage simulator", "Mô phỏng nhân sự"),
    t("Blockers", "Điểm nghẽn"),
    t("Settings", "Cài đặt"),
  ];
  const icons = [
    LayoutDashboard,
    Activity,
    ClipboardCheck,
    Users,
    GitCompareArrows,
    Network,
    ShieldCheck,
    AlertCircle,
    Settings2,
  ];
  const [tab, setTab] = useState<Tab>("home"),
    [modal, setModal] = useState(""),
    [menu, setMenu] = useState(false);
  const [saved, save] = useState(readSaved),
    [warn, setWarn] = useState(false);
  const [query, setQuery] = useState(""),
    [person, setPerson] = useState(""),
    [day, setDay] = useState(""),
    [status, setStatus] = useState(""),
    [limit, setLimit] = useState(12);
  const [title, setTitle] = useState(""),
    [message, setMessage] = useState(""),
    [note, setNote] = useState("");
  const close = () => {
    setReviewer("");
    setModal("");
    setNote("");
    setTitle("");
  };
  function go(id: Tab, p = "", d = "", s = "", q = "") {
    setTab(id);
    setPerson(p);
    setDay(d);
    setStream(null);
    setStatus(s);
    setQuery(q);
    setMenu(false);
    setLimit(12);
    close();
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    document.documentElement.lang = vi ? "vi" : "en";
  }, [vi]);
  useEffect(() => {
    function key(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        if (!document.querySelector("dialog[open]")) {
          setSearch("");
          setModal("search");
        }
      }
      if (e.key === "Escape") setMenu(false);
    }
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!message) return;
    const timer = setTimeout(() => setMessage(""), 3200);
    return () => clearTimeout(timer);
  }, [message]);
  function reconcile() {
    const next = readSaved();
    if (JSON.stringify(next) === JSON.stringify(saved)) return true;
    save(next);
    close();
    setMessage(
      t(
        "Company data changed in another tab. Check the latest record.",
        "Dữ liệu công ty đã đổi ở thẻ khác. Hãy kiểm tra lại phiếu.",
      ),
    );
    return false;
  }
  useEffect(() => {
    function refresh(event: StorageEvent) {
      if (!warn && (event.key === storageKey || event.key === null))
        reconcile();
    }
    window.addEventListener("storage", refresh);
    return () => window.removeEventListener("storage", refresh);
  }, [saved, vi, warn]);
  async function persist(v: typeof saved) {
    const write = () => {
      if (!warn && !reconcile()) return false;
      try {
        localStorage.setItem(storageKey, JSON.stringify(v));
        setWarn(false);
      } catch {
        setWarn(true);
      }
      save(v);
      return true;
    };
    try {
      return navigator.locks
        ? await navigator.locks.request(storageKey, write)
        : write();
    } catch {
      setWarn(true);
      return false;
    }
  }
  const rows = [...saved.added, ...base].map((r) => ({
    ...r,
    ...saved.patch[r.id],
  }));
  const label = (r: Row) =>
    r.source === "OUT-01"
      ? t("Exception reconciliation", "Đối soát ngoại lệ")
      : r.title || topics[r.topic][lang];
  const match = (r: Row, q = query) =>
    [label(r), r.id, team[r.person][0], streams[r.stream][lang], r.source]
      .join(" ")
      .toLowerCase()
      .includes(q.trim().toLowerCase());
  const pending = rows.filter((x) => x.state === "pending");
  const visible = rows.filter(
    (r) =>
      (status !== "active" || r.state !== "declined") &&
      (!person || person === r.person) &&
      (!day || day === r.day) &&
      (!status || status === "active" || status === r.state) &&
      match(r),
  );
  const current = rows.find((x) => x.id === modal);
  const states: Record<State, string> = {
    personal: t("Personal", "Cá nhân"),
    pending: t("In review", "Chờ duyệt"),
    verified: t("Verified", "Đã xác minh"),
    changes: t("Changes requested", "Cần sửa"),
    declined: t("Declined", "Đã từ chối"),
  };
  async function setRow(r: Row, patch: Partial<Row>) {
    if (
      !(await persist({
        ...saved,
        patch: { ...saved.patch, [r.id]: { ...saved.patch[r.id], ...patch } },
      }))
    )
      return;
    setMessage(t("Demo record updated", "Đã cập nhật bản ghi demo"));
    close();
  }
  const sensitive = (s: string) =>
    privacyFindings(s).length > 0 ||
    /@|\d{7}|secret|customer|password|khách hàng|mật khẩu/i.test(s);
  const badge = (state: State) => (
    <span className={"badge " + state}>
      <i />
      {states[state]}
    </span>
  );
  const date = (d: string) =>
    new Date(d + "T12:00:00").toLocaleDateString(vi ? "vi-VN" : "en-US", {
      month: "short",
      day: "numeric",
    });
  const nav = (i: number) => {
    const Icon = icons[i];
    return (
      <button
        key={i}
        className={"nav " + (tabs[i] === tab ? "active" : "")}
        onClick={() => go(tabs[i])}
      >
        <Icon />
        {titles[i]}
        {i === 2 && pending.length > 0 && <span>{pending.length}</span>}
      </button>
    );
  };
  const empty = (
    <div className="empty">
      {t("No records in this view.", "Không có bản ghi phù hợp.")}
    </div>
  );
  const [stream, setStream] = useState<number | null>(null);
  const inView = tab === "reviews" ? pending : visible;
  const filtered =
    stream === null ? inView : inView.filter((r) => r.stream === stream);
  function list(items: Row[], compact = false) {
    return (
      <div className={compact ? "" : "ledger-list"}>
        {!compact && items.length > 0 && (
          <div className="ledger-head" aria-hidden="true">
            <span>{t("Contribution", "Đóng góp")}</span>
            <span>{t("Member", "Thành viên")}</span>
            <span>{t("Workstream", "Nghiệp vụ")}</span>
            <span>{t("Date", "Ngày")}</span>
            <span>{t("Status", "Trạng thái")}</span>
          </div>
        )}
        {!items.length
          ? empty
          : items.map((r) => (
              <button
                className="record"
                title={
                  compact ? team[r.person][0] + " · " + date(r.day) : undefined
                }
                key={r.id}
                onClick={() => setModal(r.id)}
              >
                {!compact ? (
                  <>
                    <strong>{label(r)}</strong>
                    <span>
                      <Avatar person={r.person} size={28} />
                      {team[r.person][0]}
                    </span>
                    <span>
                      <i style={{ background: palette[r.stream] }} />
                      {streams[r.stream][lang]}
                    </span>
                    <time dateTime={r.day}>{date(r.day)}</time>
                    {r.state === "pending" && r.assignedTo ? (
                      <span className="badge pending">{delegate(r)}</span>
                    ) : (
                      badge(r.state)
                    )}
                  </>
                ) : (
                  <>
                    <Avatar person={r.person} size={32} />
                    <span className="grow">
                      <strong>{label(r)}</strong>
                      {r.state === "pending" && r.assignedTo && (
                        <small>
                          {t("Reviewer", "Người duyệt")} · {delegate(r)}
                        </small>
                      )}
                      <small className="queue-meta">
                        {team[r.person][0]} <span>·</span> {date(r.day)}
                      </small>
                    </span>
                    <ChevronRight size={16} />
                  </>
                )}
              </button>
            ))}
      </div>
    );
  }
  const [sort, setSort] = useState({ index: -1, desc: false });
  const sortValue = (row: Row) =>
    [
      label(row),
      team[row.person][0],
      streams[row.stream][lang],
      row.day,
      states[row.state],
    ][sort.index];
  const recent = rows.slice(0, 5);
  if (sort.index >= 0)
    recent.sort(
      (a, b) =>
        sortValue(a).localeCompare(sortValue(b), vi ? "vi" : "en") *
        (sort.desc ? -1 : 1),
    );
  const metricRows = rows.filter((r) => r.state !== "declined");
  const stats = [
    {
      name: t("Contributions", "Đóng góp"),
      items: metricRows,
      icon: Layers3,
      action: () => go("activity", "", "", "active"),
    },
    {
      name: t("Verified", "Đã xác minh"),
      items: rows.filter((r) => r.state === "verified"),
      icon: CheckCircle2,
      action: () => go("activity", "", "", "verified"),
    },
    {
      name: t("In review", "Chờ duyệt"),
      items: pending,
      icon: Clock3,
      action: () => go("reviews"),
    },
    {
      name: t("Contributors", "Thành viên"),
      items: metricRows,
      icon: Users,
      action: () => go("team"),
    },
  ];
  function series(items: Row[], i: number) {
    return Array.from({ length: 14 }, (_, k) => {
      const filter = items.filter((r) => r.day === days[344 + k]);
      return i === 3
        ? new Set(filter.map((r) => r.person)).size
        : filter.length;
    });
  }
  const [reviewer, setReviewer] = useState("");
  const delegate = (row: Row) =>
    row.assignedTo ? team[row.assignedTo][0] : "";
  const [search, setSearch] = useState("");
  const memberSeries =
    tab === "team"
      ? people.map((p) =>
          monthlyCounts(
            rows.filter((r) => r.person === p && r.state === "verified"),
          ),
        )
      : [];
  const isHome = tab === "home";
  const [mode, setMode] = useState<"3d" | "2d">("3d");
  return (
    <div className="shell" data-tab={tab}>
      {menu && (
        <button
          className="overlay"
          aria-label="Close menu"
          onClick={() => setMenu(false)}
        />
      )}
      <aside className={menu ? "open" : ""}>
        <button
          className="brand"
          onClick={() => {
            location.hash = "demo";
          }}
        >
          <img src="/mark.svg" width="35" alt="" />
          Curnul
        </button>
        <button
          className="org"
          aria-label={t("My spaces", "Không gian của tôi")}
          onClick={() => {
            location.hash = "demo";
          }}
        >
          <span className="bank">
            <Building2 size={17} />
          </span>
          <div>
            <strong>Northstar Bank</strong>{" "}
            <span className="demo-tag">{t("Manager", "Quản lý")}</span>
          </div>
          <ChevronDown size={15} />
        </button>
        <nav>
          <h4>{t("Workspace", "Không gian làm việc")}</h4>
          {[0, 1, 2, 3].map(nav)}
          <h4>{t("Operations", "Nghiệp vụ")}</h4>
          {[4, 5, 6, 7].map(nav)}
        </nav>
        <div className="sidebottom">
          {nav(8)}
          <button className="profile" onClick={() => setModal("profile")}>
            <Avatar person="Bình" size={36} />
            <div className="grow">
              <strong>Gia Bình</strong>
            </div>
            <ChevronRight size={15} />
          </button>
        </div>
      </aside>
      <main>
        <header>
          <button
            className="join-space btn primary"
            onClick={() => {
              location.hash = "workspace";
            }}
          >
            <LockKeyhole size={15} />
            {t("Sign in", "Đăng nhập")}
          </button>
          <button
            className="icon burger"
            aria-label="Menu"
            onClick={() => setMenu(true)}
          >
            <Menu />
          </button>
          <button
            className="mobile-logo"
            aria-label="Curnul"
            onClick={() => {
              location.hash = "demo";
            }}
          >
            <img src="/mark.svg" width="27" alt="" />
            Curnul
          </button>
          <div className="crumb">
            <button
              className="back-account"
              onClick={() => {
                location.hash = "demo";
              }}
            >
              Gia Bình
            </button>
            <ChevronRight size={14} />
            <span>Northstar Bank</span>
            <ChevronRight size={14} />
            {titles[tabs.indexOf(tab)]}
          </div>
          <button
            className="search"
            onClick={() => {
              setSearch("");
              setModal("search");
            }}
          >
            <Search size={16} />
            {t("Search workspace", "Tìm trong Curnul")}
            <kbd>⌘ K</kbd>
          </button>
          <button className="icon locale" onClick={() => setVi(!vi)}>
            <Globe2 size={16} />
            {vi ? "EN" : "VI"}
          </button>
          <button
            className="icon mini"
            onClick={() => setModal("profile")}
            aria-label="Profile"
          >
            <Avatar person="Bình" size={32} />
          </button>
        </header>
        <div className="content">
          <div className="between pagehead">
            <div className="title-line">
              <h1>
                {isHome
                  ? t("Team overview", "Tổng quan nhóm")
                  : titles[tabs.indexOf(tab)]}
              </h1>
              {isHome && (
                <span className="manager-chip">
                  {t("Manager", "Quản lý")} · Gia Bình
                </span>
              )}
              {isHome && (
                <span className="year">
                  <CalendarDays size={15} />
                  2026
                </span>
              )}
            </div>
            {(isHome || tab === "activity") && (
              <button className="btn primary" onClick={() => setModal("add")}>
                <Plus size={17} />
                {t("Add contribution", "Thêm đóng góp")}
              </button>
            )}
          </div>
          {warn && (
            <p role="alert">
              {t(
                "Storage unavailable. Changes are temporary.",
                "Không thể lưu. Thay đổi là tạm thời.",
              )}
            </p>
          )}
          {isHome && (
            <>
              <div className="stats">
                {stats.map(({ name, items, icon: Icon, action }, i) => (
                  <button className="panel stat" key={name} onClick={action}>
                    <div>
                      <Icon size={17} />
                      {name}
                      <ArrowUpRight className="open-stat" size={17} />
                    </div>
                    <div>
                      <b>
                        {(i === 3
                          ? new Set(items.map((r) => r.person)).size
                          : items.length
                        ).toLocaleString(vi ? "vi" : "en")}
                      </b>
                      {i === 3 ? (
                        <div className="faces">
                          {people
                            .filter((p) => items.some((r) => r.person === p))
                            .map((p) => (
                              <Avatar key={p} person={p} size={34} />
                            ))}
                        </div>
                      ) : (
                        <span
                          title={t(
                            "Daily counts · Dec 11–24",
                            "Theo ngày · 11–24/12",
                          )}
                        >
                          {i === 1 ? (
                            <Spark values={series(items, i)} color="#19151c" />
                          ) : (
                            <Bars values={series(items, i)} dots={i === 2} />
                          )}
                        </span>
                      )}
                    </div>
                  </button>
                ))}
              </div>
              <div className="dash-grid">
                <section className="panel heatcard">
                  <div className="between">
                    <h2>{t("Contribution activity", "Hoạt động đóng góp")}</h2>
                    <div className="tools">
                      <select
                        aria-label="Contributor"
                        value={person}
                        onChange={(e) => setPerson(e.target.value)}
                      >
                        <option value="">
                          {t("All members", "Tất cả thành viên")}
                        </option>
                        {people.map((p) => (
                          <option key={p} value={p}>
                            {team[p][0]}
                          </option>
                        ))}
                      </select>
                      <div
                        className="view-switch"
                        role="group"
                        aria-label={t("Calendar view", "Kiểu lịch")}
                      >
                        {(["2d", "3d"] as const).map((m) => (
                          <button
                            key={m}
                            type="button"
                            aria-label={m.toUpperCase()}
                            aria-pressed={mode === m}
                            onClick={() => setMode(m)}
                          >
                            {m === "2d" ? (
                              <Grid3X3 size={15} />
                            ) : (
                              <Box size={16} />
                            )}
                            {m.toUpperCase()}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                  <Heat
                    mode={mode}
                    rows={metricRows.filter(
                      (r) => !person || person === r.person,
                    )}
                    vi={vi}
                    pick={(d) => go("activity", person, d, "active")}
                  />
                </section>
                <WorkMix rows={metricRows} vi={vi} />
                <Volume rows={metricRows} vi={vi} />
                <section className="panel feed-panel">
                  <div className="between padd">
                    <h2>{t("Recent activity", "Hoạt động gần đây")}</h2>
                    <button className="link" onClick={() => go("activity")}>
                      {t("View all", "Xem tất cả")}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                  <table
                    className="recent-table"
                    aria-label={t("Recent activity", "Hoạt động gần đây")}
                  >
                    <thead>
                      <tr>
                        {[
                          t("Contribution", "Đóng góp"),
                          t("Member", "Thành viên"),
                          t("Workstream", "Nghiệp vụ"),
                          t("Date", "Ngày"),
                          t("Status", "Trạng thái"),
                        ].map((col, index) => (
                          <th
                            key={col}
                            scope="col"
                            aria-sort={
                              sort.index === index
                                ? sort.desc
                                  ? "descending"
                                  : "ascending"
                                : undefined
                            }
                          >
                            <button
                              onClick={() =>
                                setSort({
                                  index,
                                  desc:
                                    sort.index === index
                                      ? !sort.desc
                                      : index === 3,
                                })
                              }
                            >
                              {col}
                              {sort.index !== index ? (
                                <ArrowUpDown size={12} />
                              ) : sort.desc ? (
                                <ArrowDown size={12} />
                              ) : (
                                <ArrowUp size={12} />
                              )}
                            </button>
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {recent.map((r) => (
                        <tr key={r.id}>
                          <td
                            style={{
                              boxShadow: "inset 3px 0 " + palette[r.stream],
                            }}
                          >
                            <button onClick={() => setModal(r.id)}>
                              {label(r)}
                              <ArrowUpRight size={14} />
                            </button>
                          </td>
                          <td>
                            <span>
                              <Avatar person={r.person} size={25} />
                              {team[r.person][0]}
                            </span>
                          </td>
                          <td>
                            <span>
                              <i style={{ background: palette[r.stream] }} />
                              {streams[r.stream][lang]}
                            </span>
                          </td>
                          <td>{date(r.day)}</td>
                          <td>{badge(r.state)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
                <section className="panel queue-panel">
                  <div className="between padd">
                    <h2>
                      {t("Review queue", "Hàng đợi duyệt")}{" "}
                      <em>{pending.length}</em>
                    </h2>
                    <button
                      className="link"
                      onClick={() => go("reviews")}
                      aria-label={t("See reviews", "Xem xét duyệt")}
                    >
                      <ArrowUpRight size={18} />
                    </button>
                  </div>
                  {list(pending.slice(0, 3), true)}
                  <button className="queue" onClick={() => go("reviews")}>
                    {t("Open reviews", "Mở xét duyệt")}
                    <ArrowRight size={16} />
                  </button>
                </section>
              </div>
            </>
          )}
          {(tab === "activity" || tab === "reviews") && (
            <>
              <ActivityPulse
                rows={inView}
                vi={vi}
                stream={stream}
                choose={(i) => {
                  setStream(i);
                  setLimit(12);
                }}
              />
              <section className="panel">
                {tab === "activity" && (
                  <div className="tools filters">
                    <input
                      placeholder={t("Find contributions", "Tìm đóng góp")}
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                    />
                    <select
                      aria-label="Member"
                      value={person}
                      onChange={(e) => setPerson(e.target.value)}
                    >
                      <option value="">{t("All members", "Mọi người")}</option>
                      {people.map((p) => (
                        <option key={p} value={p}>
                          {team[p][0]}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="Status"
                      value={status}
                      onChange={(e) => setStatus(e.target.value)}
                    >
                      <option value="">
                        {t("All statuses", "Mọi trạng thái")}
                      </option>
                      <option value="active">
                        {t("Excluding declined", "Trừ bản ghi từ chối")}
                      </option>
                      {Object.entries(states)
                        .filter(([state]) => state !== "personal")
                        .map(([s, l]) => (
                          <option key={s} value={s}>
                            {l}
                          </option>
                        ))}
                    </select>
                    <input
                      type="date"
                      aria-label="Day"
                      value={day}
                      min="2026-01-01"
                      max={today}
                      onChange={(e) => setDay(e.target.value)}
                    />
                    <button
                      aria-label="Reset filters"
                      className="icon"
                      onClick={() => go("activity")}
                    >
                      <RotateCcw size={16} />
                    </button>
                  </div>
                )}
                {tab === "reviews" && (
                  <div className="padd between">
                    <strong>
                      {filtered.length}
                      {stream !== null && " / " + pending.length}{" "}
                      {states.pending}
                    </strong>
                    <button
                      className="link"
                      onClick={() => go("activity", "", "", "changes")}
                    >
                      {states.changes}
                      <ArrowRight size={15} />
                    </button>
                  </div>
                )}
                {list(tab === "reviews" ? filtered : filtered.slice(0, limit))}
                {tab === "activity" && filtered.length > limit && (
                  <button
                    className="queue"
                    onClick={() => setLimit(limit + 24)}
                  >
                    {t("Load more", "Xem thêm")} ({filtered.length - limit})
                  </button>
                )}
              </section>
            </>
          )}
          {tab === "team" && (
            <>
              <TeamFlow
                vi={vi}
                rows={rows.filter((r) => r.state === "verified")}
              />
              <section className="panel">
                {people.map((p, index) => {
                  const work = rows.filter(
                    (r) => r.person === p && r.state === "verified",
                  );
                  return (
                    <button
                      key={p}
                      className="record"
                      onClick={() => go("activity", p, "", "verified")}
                    >
                      <Avatar person={p} size={40} />
                      <div className="grow">
                        <strong>{team[p][0]}</strong>
                      </div>
                      <MonthlyStrip
                        values={memberSeries[index]}
                        peak={Math.max(...memberSeries.flat())}
                        vi={vi}
                      />
                      <TeamBars rows={work} vi={vi} />
                      <span>
                        <b
                          className="member-count"
                          aria-label={work.length + " " + states.verified}
                        >
                          {work.length}
                        </b>
                      </span>
                      <ChevronRight size={16} />
                    </button>
                  );
                })}
              </section>
            </>
          )}
          {(tab === "blockers" ||
            tab === "coverage" ||
            tab === "change" ||
            tab === "lineage") && <Labs key={tab} tab={tab} vi={vi} />}
          {tab === "settings" && (
            <section className="panel box">
              <h2>Northstar Bank · {t("Demo workspace", "Không gian demo")}</h2>
              <p>
                {t(
                  "Fictional team, frozen on December 24, 2026. No live banking, identity verification or AI services are connected. Keep real company data out of this demo.",
                  "Nhóm giả lập tại ngày 24/12/2026. Chưa kết nối ngân hàng, xác minh danh tính hoặc dịch vụ AI. Không nhập dữ liệu thật.",
                )}
              </p>
              <button className="btn" onClick={() => setVi(!vi)}>
                <Globe2 size={16} />
                {t("Tiếng Việt", "English")}
              </button>{" "}
              <button className="btn" onClick={() => setModal("reset")}>
                <RotateCcw size={16} />
                {t("Reset demo", "Đặt lại demo")}
              </button>
            </section>
          )}
          <footer>
            Curnul ·{" "}
            {t(
              "Synthetic data · Dec 24, 2026 · Local demo",
              "Dữ liệu giả lập · 24/12/2026 · Demo cục bộ",
            )}
          </footer>
        </div>
      </main>
      {modal && (
        <Modal
          close={close}
          title={
            current
              ? current.id
              : modal === "profile"
                ? t("My profile", "Hồ sơ cá nhân")
                : modal === "search"
                  ? t("Search workspace", "Tìm trong Curnul")
                  : modal === "reset"
                    ? t("Reset this browser?", "Đặt lại dữ liệu?")
                    : t("Add contribution", "Thêm đóng góp")
          }
        >
          {modal === "search" && (
            <>
              <input
                autoFocus
                placeholder={t(
                  "Search by title, ID or person",
                  "Tìm theo tên, mã hoặc người",
                )}
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
              {list(rows.filter((r) => match(r, search)).slice(0, 5), true)}
              <button
                className="btn"
                onClick={() => go("activity", "", "", "", search)}
              >
                {t("All results", "Tất cả kết quả")}
              </button>
            </>
          )}
          {modal === "reset" && (
            <>
              <p>
                {t(
                  "Reset Northstar Bank contributions and reviews only.",
                  "Chỉ đặt lại đóng góp và xét duyệt của Northstar Bank.",
                )}
              </p>
              <button
                className="btn primary"
                onClick={async () => {
                  if (await persist(blank)) go("home");
                }}
              >
                {t("Restore demo", "Khôi phục demo")}
              </button>
            </>
          )}
          {modal === "add" && (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                if (!title.trim() || sensitive(title)) return;
                const fd = new FormData(e.currentTarget);
                const row: Row = {
                  day: today,
                  id: "DEMO-" + (saved.added.length + 1),
                  title: title.trim(),
                  role: Number(fd.get("role")),
                  stream: Number(fd.get("stream")),
                  topic: 0,
                  person: "Bình",
                  state: "pending",
                };
                if (
                  !(await persist({ ...saved, added: [row, ...saved.added] }))
                )
                  return;
                go("reviews");
                setMessage(t("Added to review queue", "Đã thêm vào hàng chờ"));
              }}
            >
              <small>
                {t(
                  "Synthetic examples only. Stored in this browser.",
                  "Chỉ nhập ví dụ giả lập. Lưu tại trình duyệt.",
                )}
              </small>
              <label>
                {t("Contribution title", "Tên đóng góp")}
                <input
                  autoFocus
                  required
                  maxLength={90}
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder={t("What changed?", "Bạn đã thay đổi gì?")}
                />
              </label>
              {sensitive(title) && (
                <p role="alert">
                  {t(
                    "Possible sensitive information. Remove names, IDs or contact details.",
                    "Có thể chứa dữ liệu nhạy cảm. Hãy bỏ thông tin riêng.",
                  )}
                </p>
              )}
              <label>
                {t("Project", "Dự án")}
                <select name="stream">
                  {streams.map((s, i) => (
                    <option key={i} value={i}>
                      {s[lang]}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                {t("Your role", "Vai trò")}
                <select name="role">
                  {roles.map((s, i) => (
                    <option key={i} value={i}>
                      {s[lang]}
                    </option>
                  ))}
                </select>
              </label>
              <button
                disabled={!title.trim() || sensitive(title)}
                className="btn primary"
              >
                {t("Submit for review", "Gửi xét duyệt")}
              </button>
            </form>
          )}
          {current && (
            <>
              <h3>{label(current)}</h3>
              <div className="tools">
                <Avatar person={current.person} />
                {team[current.person][0]} · {roles[current.role][lang]}
                {badge(current.state)}
              </div>
              <p>
                {streams[current.stream][lang]} · {current.day} ·{" "}
                {current.source || current.id}
              </p>
              <small>
                {t(
                  "Simulation only. A reviewer checks the role separately from business impact. No live credential is issued.",
                  "Mô phỏng xét duyệt vai trò tách biệt với tác động. Không cấp chứng nhận thật.",
                )}
              </small>
              {current.source && (
                <button className="btn" onClick={() => go("lineage")}>
                  <Network size={16} />
                  OUT-01
                </button>
              )}
              {current.topic === 0 && !current.title && (
                <button className="btn" onClick={() => go("change")}>
                  <FileText size={16} />
                  {t("Inspect procedure", "Xem quy trình")}
                </button>
              )}
              {current.state === "pending" && (
                <>
                  <form
                    className="manager-assign"
                    onSubmit={(e) => {
                      e.preventDefault();
                      const raw = new FormData(e.currentTarget).get("assignee");
                      const assignedTo = people.find(
                        (p) => p === raw && p !== current.person,
                      );
                      if (raw && !assignedTo) return;
                      setRow(current, { assignedTo });
                    }}
                  >
                    <label>
                      {t("Assign reviewer", "Phân công người duyệt")}
                      <select
                        name="assignee"
                        defaultValue={current.assignedTo ?? ""}
                      >
                        <option value="">
                          {t("Unassigned", "Chưa phân công")}
                        </option>
                        {people
                          .filter((p) => p !== current.person)
                          .map((p) => (
                            <option key={p} value={p}>
                              {team[p][0]}
                            </option>
                          ))}
                      </select>
                    </label>
                    <button type="submit" className="btn">
                      {t("Save assignment", "Lưu phân công")}
                    </button>
                  </form>
                  {current.person === "Bình" && (
                    <label>
                      {t(
                        "Simulate an independent reviewer",
                        "Mô phỏng người duyệt độc lập",
                      )}
                      <select
                        aria-label="Reviewer"
                        value={reviewer}
                        onChange={(e) => setReviewer(e.target.value)}
                      >
                        <option value="">
                          {t("Choose a reviewer", "Chọn người duyệt")}
                        </option>
                        {people
                          .filter(
                            (p) =>
                              p !== current.person &&
                              (!current.assignedTo || p === current.assignedTo),
                          )
                          .map((p) => (
                            <option key={p} value={p}>
                              {team[p][0]}
                            </option>
                          ))}
                      </select>
                    </label>
                  )}
                  {current.assignedTo &&
                  current.person !== "Bình" &&
                  current.assignedTo !== "Bình" ? (
                    <strong>
                      {t("Assigned to", "Đã giao cho")} {delegate(current)}
                    </strong>
                  ) : (
                    <>
                      <label>
                        {t("Correction request", "Yêu cầu sửa")}
                        <input
                          placeholder={t(
                            "Optional · synthetic text only",
                            "Tùy chọn · chỉ dữ liệu giả",
                          )}
                          value={note}
                          maxLength={120}
                          onChange={(e) => setNote(e.target.value)}
                        />
                      </label>
                      {sensitive(note) && (
                        <small role="alert">
                          {t("Remove sensitive details", "Bỏ dữ liệu nhạy cảm")}
                        </small>
                      )}
                      <div className="tools wrap">
                        <button
                          className="btn primary"
                          disabled={
                            !!note.trim() ||
                            (current.person === "Bình" && !reviewer)
                          }
                          onClick={() =>
                            setRow(current, {
                              state: "verified",
                              reviewer: reviewer || "Bình",
                              assignedTo: undefined,
                            })
                          }
                        >
                          {t("Verify role", "Xác nhận vai trò")}
                        </button>
                        <button
                          className="btn"
                          disabled={
                            !note.trim() ||
                            sensitive(note) ||
                            (current.person === "Bình" && !reviewer)
                          }
                          onClick={() =>
                            setRow(current, {
                              state: "changes",
                              note,
                              assignedTo: undefined,
                            })
                          }
                        >
                          {t("Request changes", "Yêu cầu sửa")}
                        </button>
                        <button
                          className="btn"
                          disabled={current.person === "Bình" && !reviewer}
                          onClick={() =>
                            setRow(current, {
                              state: "declined",
                              assignedTo: undefined,
                            })
                          }
                        >
                          {t("Decline", "Từ chối")}
                        </button>
                      </div>
                    </>
                  )}
                </>
              )}
              {current.state === "changes" && (
                <>
                  <p>{current.note}</p>
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      setRow(current, {
                        role: Number(new FormData(e.currentTarget).get("role")),
                        state: "pending",
                      });
                    }}
                  >
                    <select
                      name="role"
                      aria-label="Role"
                      defaultValue={current.role}
                    >
                      {roles.map((r, i) => (
                        <option key={i} value={i}>
                          {r[lang]}
                        </option>
                      ))}
                    </select>
                    <button className="btn primary">
                      {t("Resubmit role", "Gửi lại vai trò")}
                    </button>
                  </form>
                </>
              )}
              {current.state === "verified" && current.reviewer && (
                <small>
                  {t("Simulated reviewer", "Người duyệt giả lập")} ·{" "}
                  {current.reviewer}
                </small>
              )}
              {current.state === "verified" && (
                <button
                  className="btn"
                  onClick={() => setRow(current, { state: "pending" })}
                >
                  {t("Reopen review", "Mở lại xét duyệt")}
                </button>
              )}
            </>
          )}
          {modal === "profile" && (
            <>
              <div className="tools">
                <Avatar person="Bình" size={48} />
                <h2>Gia Bình</h2>
              </div>
              <small>
                <LockKeyhole size={13} />{" "}
                {t(
                  "Private • only sample evidence is available for export",
                  "Riêng tư • chỉ xuất dữ liệu mẫu",
                )}
              </small>
              <button
                className="btn"
                onClick={() => {
                  location.hash = "demo";
                }}
              >
                {t("My spaces", "Không gian của tôi")}
              </button>
              <button className="btn" onClick={() => go("activity", "Bình")}>
                {t("My contributions", "Đóng góp của tôi")}
              </button>
              <button
                className="btn"
                onClick={() => {
                  const a = document.createElement("a");
                  a.href =
                    "data:text/plain;charset=utf-8," +
                    encodeURIComponent(
                      "Curnul • DEMO ONLY\nGia Bình\n" +
                        rows
                          .filter(
                            (r) =>
                              r.person === "Bình" &&
                              r.state === "verified" &&
                              r.source === "OUT-01",
                          )
                          .map((r) => roles[r.role][lang] + " • " + r.source)
                          .filter((x, i, a) => a.indexOf(x) === i)
                          .join("\n"),
                    );
                  a.download = "Curnul-demo.txt";
                  a.click();
                }}
              >
                <Download size={16} />
                {t("Export sample role", "Xuất vai trò mẫu")}
              </button>
            </>
          )}
        </Modal>
      )}
      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
