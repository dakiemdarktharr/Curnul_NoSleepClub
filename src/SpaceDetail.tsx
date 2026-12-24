import { useEffect, useRef, useState } from "react";
import { LockKeyhole, Plus, RotateCcw, Users } from "lucide-react";
import { roles, team, today } from "./data";
import type { Person } from "./engine";
import { Avatar, Heat } from "./Visuals";
import {
  addDemoRow,
  demoRows,
  demoTitle,
  resetDemoSpace,
  type DemoSpace,
} from "./demoSpaces";
import "./spaceDetail.css";

type Props = { space: DemoSpace; vi: boolean; onChange: () => void };

export default function SpaceDetail(props: Props) {
  if (props.space.kind === "company") return null;
  return <PrivateDetail key={props.space.id} {...props} />;
}

function PrivateDetail({ space, vi, onChange }: Props) {
  const [member, setMember] = useState<Person>();
  const [day, setDay] = useState<string>();
  const [limit, setLimit] = useState(8);
  const [mode, setMode] = useState<"2d" | "3d">("2d");
  const [action, setAction] = useState<"add" | "reset">();
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const personal = space.kind === "project";
  const rows = demoRows(space.id);
  const selected = member ? rows.filter((r) => r.person === member) : rows;
  const visible = day ? selected.filter((r) => r.day === day) : selected;
  const date = new Intl.DateTimeFormat(vi ? "vi-VN" : "en-US", {
    day: "numeric",
    month: "short",
    timeZone: "UTC",
  });
  const add = vi ? "Thêm đóng góp" : "Add contribution";
  const reset = vi ? "Đặt lại bản demo" : "Reset demo";
  const all = vi ? "Tất cả thành viên" : "All members";
  const states = {
    personal: vi ? "Cá nhân" : "Personal",
    pending: vi ? "Chờ duyệt" : "In review",
    verified: vi ? "Đã xác minh" : "Verified",
    changes: vi ? "Cần sửa" : "Changes requested",
    declined: vi ? "Từ chối" : "Declined",
  };
  function pick(next?: string) {
    setDay(next);
    setLimit(8);
  }
  useEffect(() => {
    if (action) dialog.current?.showModal();
  }, [action]);
  return (
    <div className="space-detail">
      <div className="sd-line pagehead">
        <div>
          <div className="sd-kind" style={{ color: space.color }}>
            <LockKeyhole size={14} />
            {personal
              ? vi
                ? "Dự án cá nhân"
                : "Personal project"
              : vi
                ? "Nhóm riêng tư"
                : "Private group"}
          </div>
          <h1>{space.name}</h1>
        </div>
        <button className="sd-primary" onClick={() => setAction("add")}>
          <Plus size={18} />
          {add}
        </button>
      </div>
      <div className="sd-members">
        {!personal && (
          <button
            aria-pressed={!member}
            onClick={() => {
              setMember(undefined);
              pick();
            }}
          >
            <Users size={17} />
            {all}
          </button>
        )}
        {space.members.map((person) => {
          const label = team[person][0];
          const content = (
            <>
              <Avatar person={person} size={27} />
              {label}
              <b>{rows.filter((r) => r.person === person).length}</b>
            </>
          );
          return personal ? (
            <span key={person}>{content}</span>
          ) : (
            <button
              key={person}
              aria-label={label}
              aria-pressed={member === person}
              onClick={() => {
                setMember(person);
                pick();
              }}
            >
              {content}
            </button>
          );
        })}
      </div>
      <section className="sd-calendar">
        <div className="sd-line">
          <h2>{vi ? "Lịch đóng góp" : "Contribution calendar"} · 2026</h2>
          <div className="sd-switch">
            {(["2d", "3d"] as const).map((m) => (
              <button
                key={m}
                aria-pressed={m === mode}
                onClick={() => setMode(m)}
              >
                {m.toUpperCase()}
              </button>
            ))}
          </div>
        </div>
        <Heat rows={selected} vi={vi} pick={pick} mode={mode} />
      </section>
      <section className="sd-list">
        <div className="sd-line">
          <h2 aria-live="polite">
            {day
              ? date.format(new Date(day))
              : vi
                ? "Hoạt động gần đây"
                : "Recent activity"}{" "}
            · {visible.length}
          </h2>
          {day && (
            <button className="sd-secondary" onClick={() => pick()}>
              {vi ? "Tất cả ngày" : "All dates"}
            </button>
          )}
        </div>
        {visible.slice(0, limit).map((row) => (
          <div className="sd-row" key={row.id}>
            <Avatar person={row.person} />
            <div>
              {demoTitle(row, vi)}
              <small>
                {team[row.person][0]} · {roles[row.role][+vi]} ·{" "}
                <time dateTime={row.day}>{date.format(new Date(row.day))}</time>
              </small>
            </div>
            <span className={"badge " + row.state}>{states[row.state]}</span>
          </div>
        ))}
        {!visible.length && (
          <p className="muted">
            {vi ? "Không có đóng góp nào." : "No contributions."}
          </p>
        )}
        {visible.length > limit && (
          <button className="sd-secondary" onClick={() => setLimit(limit + 8)}>
            {vi ? "Xem thêm" : "Show more"}
          </button>
        )}
      </section>
      <button className="sd-reset" onClick={() => setAction("reset")}>
        <RotateCcw size={15} />
        {reset}
      </button>
      <dialog
        ref={dialog}
        aria-labelledby="sd-title"
        onClose={() => {
          setAction(undefined);
          setError(false);
        }}
      >
        {action && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (action === "add") {
                const data = new FormData(e.currentTarget);
                if (
                  !addDemoRow(
                    space.id,
                    String(data.get("title")).trim(),
                    Number(data.get("role")),
                  )
                ) {
                  setError(true);
                  return;
                }
              } else if (!resetDemoSpace(space.id)) {
                setError(true);
                return;
              }
              setMember(undefined);
              pick();
              dialog.current?.close();
              onChange();
            }}
          >
            <h2 id="sd-title">{action === "add" ? add : reset}</h2>
            {action === "add" ? (
              <>
                <p className="muted">
                  {space.name} · Gia Bình · {date.format(new Date(today))} ·{" "}
                  {personal ? states.personal : states.pending}
                </p>
                <label>
                  {vi ? "Tiêu đề" : "Title"}
                  <input
                    required
                    maxLength={90}
                    name="title"
                    autoComplete="off"
                  />
                </label>
                <label>
                  {vi ? "Vai trò" : "Role"}
                  <select name="role">
                    {roles.map((role, i) => (
                      <option key={i} value={i}>
                        {role[+vi]}
                      </option>
                    ))}
                  </select>
                </label>
                <p className="muted">
                  {vi
                    ? "Chỉ dùng dữ liệu giả lập. Thay đổi được lưu trên trình duyệt này."
                    : "Use fictional data only. Changes are saved in this browser."}
                </p>
                {error && (
                  <p role="alert">
                    {vi
                      ? "Không lưu được. Kiểm tra tiêu đề, bỏ thông tin nhạy cảm và kiểm tra bộ nhớ trình duyệt."
                      : "Could not save. Check the title, remove sensitive details and check browser storage."}
                  </p>
                )}
              </>
            ) : (
              <p>
                {vi
                  ? `Xóa các đóng góp bạn đã thêm vào ${space.name}? Các không gian khác vẫn giữ nguyên.`
                  : `Remove your added contributions from ${space.name}? Other spaces will stay unchanged.`}
              </p>
            )}
            {action === "reset" && error && (
              <p role="alert">
                {vi
                  ? "Không thể đặt lại bộ nhớ trình duyệt."
                  : "Could not reset browser storage."}
              </p>
            )}
            <div className="sd-line">
              <button
                className="sd-secondary"
                type="button"
                onClick={() => dialog.current?.close()}
              >
                {vi ? "Hủy" : "Cancel"}
              </button>
              <button className="sd-primary" type="submit">
                {action === "add"
                  ? vi
                    ? "Lưu"
                    : "Save"
                  : vi
                    ? "Xác nhận đặt lại"
                    : "Confirm reset"}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </div>
  );
}
