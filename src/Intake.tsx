import "./feedReceipt.css";
import { FeedVersions, outcomeNames } from "./FeedVersions";
import { useId, useRef, useState } from "react";
import { privacyFindings, type PrivacyKind } from "../shared/privacy";
import { PrivacyWarning } from "./Privacy";

import { parseSample, type ImportStats, type Sample } from "../shared/import";
import type { WorkspaceData } from "../shared/session";

type Source = Sample["source"];
type Inbox = NonNullable<WorkspaceData["inbox"]>;
type Release = NonNullable<WorkspaceData["feedSync"]>["release"];
type Props = {
  vi: boolean;
  stats?: ImportStats;
  feedSync?: WorkspaceData["feedSync"];
  feedComparison?: WorkspaceData["feedComparison"];
  inbox: Inbox | null | undefined;
  send: (action: string, fields: Record<string, unknown>) => void;
  busy: boolean;
};

const withdrawalWarning = (vi: boolean) =>
  vi
    ? "Bản ghi đã rút không thể liên kết. Việc rút có thể gỡ cặp, thu hồi quyền xuất và ngừng chia sẻ chứng nhận liên quan. Nhập phiên bản cũ hơn không khôi phục bản ghi."
    : "Withdrawn records cannot be linked. Withdrawal can unlink a pair, revoke export permissions and stop sharing affected credentials. Older versions cannot restore a record.";

function GitHubSamples({
  vi,
  feedSync,
  feedComparison,
  disabled,
  pull,
}: Pick<Props, "vi" | "feedSync" | "feedComparison"> & {
  disabled: boolean;
  pull: (release: Release) => void;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [release, setRelease] = useState<Release>(feedSync?.release ?? 1);
  const warning = [
    t(
      "Both sources are imported together or neither is saved.",
      "Hệ thống nhập cả hai nguồn cùng lúc hoặc không lưu nguồn nào.",
    ),
    release >= 3
      ? withdrawalWarning(vi)
      : t(
          "Changes can unlink records, revoke export permissions and stop sharing affected credentials.",
          "Thay đổi có thể gỡ liên kết, thu hồi quyền xuất và ngừng chia sẻ chứng nhận liên quan.",
        ),
  ].join(" ");
  const sample = {
    1: t(
      "Release 1 contains three tickets (DEMO-T-801 to 803) and three procedures (DEMO-S-801 to 803).",
      "Bản 1 có ba ticket (DEMO-T-801 đến 803) và ba quy trình (DEMO-S-801 đến 803).",
    ),
    2: t(
      "Release 2 updates DEMO-T-801 and DEMO-S-802 and adds DEMO-T-804 and DEMO-S-804.",
      "Bản 2 cập nhật DEMO-T-801 và DEMO-S-802, đồng thời thêm DEMO-T-804 và DEMO-S-804.",
    ),
    3: t(
      "Release 3 withdraws DEMO-T-801 and DEMO-S-802 at v3. Other rows match release 2.",
      "Bản 3 rút DEMO-T-801 và DEMO-S-802 ở phiên bản v3. Các dòng khác giữ nguyên như bản 2.",
    ),
    4: t(
      "Release 4 adds tickets and SOPs 805–824. DEMO-T-801 and DEMO-S-802 remain withdrawn.",
      "Bản 4 thêm ticket và SOP từ 805 đến 824. DEMO-T-801 và DEMO-S-802 vẫn ở trạng thái đã rút.",
    ),
  }[release];
  const pageSummary = t(
    "2 pages per source × 12 rows · 48 total · 46 active · 2 withdrawn",
    "2 trang mỗi nguồn × 12 dòng · Tổng 48 · 46 đang dùng · 2 đã rút",
  );
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("GitHub samples", "Mẫu từ GitHub")}</h2>
      <label>
        {t("Sample release", "Bản mẫu")}
        <select
          aria-label={t("Sample release", "Bản mẫu")}
          value={release}
          onChange={(event) => {
            const next = Number(event.target.value);
            if (next === 1 || next === 2 || next === 3 || next === 4)
              setRelease(next);
          }}
        >
          <option value="1">{t("Release 1", "Bản 1")}</option>
          <option value="2">{t("Release 2", "Bản 2")}</option>
          <option value="3">{t("Release 3", "Bản 3")}</option>
          <option value="4">{t("Release 4", "Bản 4")}</option>
        </select>
      </label>
      <div aria-live="polite">
        {release === 4 && <strong>{pageSummary}</strong>}
        <p className={release >= 3 ? "ws-error" : undefined}>{sample}</p>
      </div>
      <small>{warning}</small>
      <button
        className="btn primary"
        type="button"
        disabled={disabled}
        onClick={() => {
          if (
            window.confirm(
              [
                t(
                  `Pull both GitHub sources for release ${release}?`,
                  `Lấy cả hai nguồn GitHub của bản ${release}?`,
                ),
                release === 4 ? pageSummary + "\n" + sample : sample,
                warning,
              ].join("\n\n"),
            )
          )
            pull(release);
        }}
      >
        {t("Pull both sources", "Lấy cả hai nguồn")}
      </button>
      {feedSync && (
        <div className="ws-hint" role="status">
          <b>
            {t(
              "Last successful pull · Release ",
              "Lần lấy thành công gần nhất · Bản ",
            )}
            {feedSync.release}
          </b>
          <p>
            <time dateTime={feedSync.at}>
              {new Date(feedSync.at).toLocaleString(vi ? "vi-VN" : "en-GB")}
            </time>
            {feedSync.release === 4 &&
              t(" · 4 pages imported", " · Đã nhập 4 trang")}
          </p>
          <table
            className="feed-receipt"
            aria-label={t("Import results", "Kết quả nhập")}
          >
            <thead>
              <tr>
                <th scope="col">{t("Records", "Bản ghi")}</th>
                {(["ticket", "sop"] as const).map((source) => {
                  const counts = feedSync[source];
                  return (
                    <th key={source} scope="col">
                      {source === "ticket" ? "Ticket" : "SOP"}
                      <span className="fr-strip" aria-hidden="true">
                        {(
                          ["added", "updated", "unchanged", "older"] as const
                        ).map((key) => (
                          <i
                            key={key}
                            data-stat={key}
                            style={{ flex: counts[key] }}
                          />
                        ))}
                      </span>
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {(["added", "updated", "unchanged", "older"] as const).map(
                (key) => (
                  <tr key={key}>
                    <th scope="row">
                      <i data-stat={key} />
                      {outcomeNames[key][+vi]}
                    </th>
                    <td>{feedSync.ticket[key]}</td>
                    <td>{feedSync.sop[key]}</td>
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}
      {feedSync?.rows && (
        <FeedVersions
          key={feedSync.at + String(!!feedComparison)}
          vi={vi}
          rows={feedSync.rows}
          comparison={feedComparison}
        />
      )}
      <details>
        <summary>{t("Sources and replay", "Nguồn và cách nhập lại")}</summary>
        <p>
          {t(
            "The server reads two fixed public sources of synthetic data on GitHub. No workspace records are sent to GitHub.",
            "Máy chủ đọc hai nguồn dữ liệu giả lập công khai, cố định trên GitHub. Hệ thống không gửi bản ghi của nhóm lên GitHub.",
          )}
        </p>
        <small>
          {t(
            "Exact matches stay unchanged. Older versions are ignored. Pulling an earlier release does not roll back newer rows.",
            "Bản ghi trùng khớp được giữ nguyên. Hệ thống bỏ qua phiên bản cũ, nên lấy bản trước không ghi đè dữ liệu mới hơn.",
          )}
        </small>
      </details>
    </section>
  );
}

function sampleUrl(source: Source) {
  const sample: Sample = {
    source,
    rows: [
      {
        id: source === "ticket" ? "DEMO-T-001" : "DEMO-S-001",
        title: "Demo reconciliation check",
        version: 1,
      },
    ],
  };
  return (
    "data:application/json;charset=utf-8," +
    encodeURIComponent(JSON.stringify(sample, null, 2))
  );
}

type FileWarning = { findings: PrivacyKind[]; rows: number[] };

async function readSample(file: File): Promise<Sample | FileWarning> {
  if (!file.size || file.size > 12 * 1024) throw Error("size");
  const value = JSON.parse(
    new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer()),
  );
  // Check before schema validation, since some contact details also violate
  // the sample title format. Never put flagged titles in preview state.
  if (Array.isArray(value?.rows) && value.rows.length <= 20) {
    const rows: number[] = [];
    const findings = new Set<PrivacyKind>();
    for (const [i, row] of value.rows.entries()) {
      if (typeof row?.title !== "string") continue;
      const kinds = privacyFindings(row.title);
      if (kinds.length) rows.push(i + 1);
      for (const kind of kinds) findings.add(kind);
    }
    if (rows.length) return { findings: [...findings], rows };
  }
  return parseSample(value);
}

function SampleFile({ vi, busy, send }: Pick<Props, "vi" | "busy" | "send">) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [sample, setSample] = useState<Sample | null>(null);
  const [warning, setWarning] = useState<FileWarning | null>(null);
  const warningId = useId();
  const [approved, setApproved] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(0);
  const consentId = useId();
  const withdrawn = sample?.rows.filter((row) => row.withdrawn) ?? [];

  async function select(file?: File) {
    const sequence = ++request.current;
    setSample(null);
    setWarning(null);
    setApproved(false);
    setError("");
    if (!file) return;
    try {
      const next = await readSample(file);
      if (sequence !== request.current) return;
      if ("findings" in next) setWarning(next);
      else setSample(next);
    } catch (e) {
      if (sequence === request.current)
        setError(e instanceof Error ? e.message : "format");
    }
  }

  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Import a JSON sample", "Nhập tệp JSON mẫu")}</h2>
      <p>
        {t(
          "Choose a fictional file up to 12 KiB with 1–20 rows. Review it locally before sending it to this workspace. A source update can unlink a pair.",
          "Chọn tệp giả lập tối đa 12 KiB, gồm 1–20 dòng. Kiểm tra trên máy trước khi gửi vào không gian này. Cập nhật nguồn có thể tự gỡ liên kết.",
        )}
      </p>
      <div className="ws-row">
        <a download="demo-ticket.json" href={sampleUrl("ticket")}>
          {t("Download ticket sample", "Tải mẫu ticket")}
        </a>
        <a download="demo-sop.json" href={sampleUrl("sop")}>
          {t("Download SOP sample", "Tải mẫu SOP")}
        </a>
      </div>
      <details>
        <summary>
          {t("Withdraw a record in JSON", "Rút bản ghi bằng JSON")}
        </summary>
        <p>
          {t(
            "Keep the ID, increase the version and replace the title field with withdrawn set to true.",
            "Giữ mã bản ghi, tăng phiên bản và thay trường title bằng withdrawn với giá trị true.",
          )}
        </p>
        <code>{'{"id":"DEMO-T-001","version":2,"withdrawn":true}'}</code>
      </details>
      <label>
        {t("Sample JSON file", "Tệp JSON mẫu")}
        <input
          type="file"
          aria-invalid={!!warning || !!error}
          aria-describedby={warningId}
          accept=".json,application/json"
          onChange={(e) => {
            void select(e.target.files?.[0]);
            e.target.value = "";
          }}
        />
      </label>
      <PrivacyWarning
        id={warningId}
        vi={vi}
        findings={warning?.findings ?? []}
        rows={warning?.rows}
      />
      {error && (
        <p role="alert" className="ws-error">
          {error === "size"
            ? t(
                "Choose a nonempty file up to 12 KiB.",
                "Chọn tệp có dữ liệu, tối đa 12 KiB.",
              )
            : t(
                "Invalid sample. Use a unique ID such as DEMO-T-001 or DEMO-S-001 and a version from 1 to 9999. Include either a title starting with “Demo ” up to 100 characters or withdrawn set to true.",
                "Tệp không hợp lệ. Dùng mã riêng như DEMO-T-001 hoặc DEMO-S-001 và phiên bản 1–9999. Chọn một trong hai trường, title bắt đầu bằng “Demo ” tối đa 100 ký tự hoặc withdrawn có giá trị true.",
              )}
        </p>
      )}
      {sample && (
        <>
          <div role="status">
            <b>
              {sample.source === "ticket" ? "Ticket" : "SOP"} ·{" "}
              {sample.rows.length}
            </b>
            {sample.rows.map((row) => (
              <p key={row.id} className="ws-event">
                <code>{row.id}</code> · v{row.version} ·{" "}
                {row.withdrawn ? (
                  <b className="ws-danger">
                    {t("Withdraw record", "Rút bản ghi")}
                  </b>
                ) : (
                  row.title
                )}
              </p>
            ))}
          </div>
          {withdrawn.length > 0 && (
            <p role="status" className="ws-error">
              {withdrawalWarning(vi)}
            </p>
          )}
          <div className="ws-row">
            <input
              type="checkbox"
              id={consentId}
              checked={approved}
              onChange={(e) => setApproved(e.target.checked)}
            />
            <label htmlFor={consentId}>
              {t(
                "I confirm this file contains synthetic records only.",
                "Tôi xác nhận tệp này chỉ chứa dữ liệu giả lập.",
              )}
            </label>
          </div>
          <button
            className="btn primary"
            type="button"
            disabled={busy || !approved}
            onClick={() => {
              if (
                withdrawn.length &&
                !window.confirm(
                  [
                    t("Import these withdrawals?", "Nhập các yêu cầu rút này?"),
                    withdrawn
                      .map((row) => row.id + " · v" + row.version)
                      .join("\n"),
                    withdrawalWarning(vi),
                  ].join("\n\n"),
                )
              )
                return;
              setApproved(false);
              send("import", { source: sample.source, rows: sample.rows });
            }}
          >
            {t("Import JSON", "Nhập JSON")}
          </button>
        </>
      )}
    </section>
  );
}

export default function Intake({
  vi,
  inbox,
  send,
  busy,
  stats,
  feedSync,
  feedComparison,
}: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [reverse, setReverse] = useState(false);
  const [updated, setUpdated] = useState(false);
  const [selected, setSelected] = useState({ ticket: "", sop: "" });
  const [confirmed, setConfirmed] = useState("");
  const [correction, setCorrection] = useState<{
    key: string;
    reason: string;
    approved: boolean;
  } | null>(null);
  const reverseId = useId();
  const updatedId = useId();
  const confirmId = useId();
  const unlinkId = useId();
  const pending = inbox?.pending ?? [];
  const withdrawn = inbox?.withdrawn ?? [];
  const withdrawnHeading = useId();
  const links = inbox?.links ?? [];
  const history = inbox?.history?.slice(0, 100) ?? [];
  const changes = inbox?.changes?.slice(0, 100) ?? [];
  const revision = inbox?.revision;
  const rowCount = pending.length + 2 * links.length + withdrawn.length;
  const reasons = [
    ["wrong_pair", t("Wrong pair", "Liên kết nhầm")],
    ["duplicate", t("Duplicate", "Trùng lặp")],
    ["other", t("Other", "Khác")],
  ];
  const tickets = pending.filter((row) => row.source === "ticket");
  const sops = pending.filter((row) => row.source === "sop");
  const ticket = tickets.find((row) => row.id === selected.ticket);
  const sop = sops.find((row) => row.id === selected.sop);
  const pair =
    ticket && sop
      ? JSON.stringify([
          revision,
          ticket.id,
          ticket.title,
          ticket.version,
          sop.id,
          sop.title,
          sop.version,
        ])
      : "";

  function sync(source: Source) {
    setConfirmed("");
    setCorrection(null);
    send("sync", { source, reverse, edition: updated ? 2 : 1 });
  }

  function picker(source: Source, rows: Inbox["pending"]) {
    const label = source === "ticket" ? "Ticket" : "SOP";
    return (
      <label>
        {label}
        <select
          name={source}
          aria-label={label}
          disabled={!rows.length}
          value={
            rows.some((row) => row.id === selected[source])
              ? selected[source]
              : ""
          }
          onChange={(event) => {
            setConfirmed("");
            setSelected({ ...selected, [source]: event.target.value });
          }}
        >
          <option value="">
            {rows.length
              ? t("Choose a record", "Chọn bản ghi")
              : t("None pending", "Không có bản ghi chờ")}
          </option>
          {rows.map((row) => (
            <option key={row.id} value={row.id}>
              {row.id} · v{row.version} · {row.title}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <fieldset className="ws-stack" disabled={busy} aria-busy={busy}>
      <GitHubSamples
        vi={vi}
        feedSync={feedSync}
        feedComparison={feedComparison}
        disabled={busy || revision === undefined}
        pull={(release) => {
          if (busy || !inbox || revision === undefined) return;
          setSelected({ ticket: "", sop: "" });
          setConfirmed("");
          setCorrection(null);
          send("pullFeeds", {
            release,
            revision,
            rowCount,
          });
        }}
      />
      <section className="panel ws-box ws-stack">
        <h2>{t("Import sample records", "Nhập bản ghi mẫu")}</h2>
        <p>
          {t(
            "These built-in simulations run separately from GitHub. Neither uses real records. Linking never publishes a credential.",
            "Hai bộ mẫu có sẵn hoạt động riêng với GitHub và chỉ dùng dữ liệu giả lập. Liên kết không tự công khai chứng nhận.",
          )}
        </p>
        <div className="ws-row">
          <input
            id={updatedId}
            type="checkbox"
            checked={updated}
            onChange={(e) => setUpdated(e.target.checked)}
          />
          <label htmlFor={updatedId}>
            {t("Use updated sample", "Dùng mẫu đã cập nhật")}
          </label>
        </div>
        {updated && (
          <small>
            {t(
              "A changed source automatically unlinks the affected pair. Review both records again.",
              "Khi nguồn thay đổi, hệ thống tự gỡ cặp liên quan. Hãy đối chiếu lại hai bản ghi.",
            )}
          </small>
        )}
        <div className="ws-row">
          <button type="button" className="btn" onClick={() => sync("ticket")}>
            {t("Sync tickets", "Đồng bộ ticket")}
          </button>
          <button type="button" className="btn" onClick={() => sync("sop")}>
            {t("Sync SOPs", "Đồng bộ SOP")}
          </button>
        </div>
        <div className="ws-row">
          <input
            id={reverseId}
            type="checkbox"
            checked={reverse}
            onChange={(e) => setReverse(e.target.checked)}
          />
          <label htmlFor={reverseId}>
            {t(
              "Read records in reverse order",
              "Đọc bản ghi theo thứ tự ngược",
            )}
          </label>
        </div>
      </section>

      {stats && (
        <p className="ws-hint" role="status">
          <b>{t("Last import", "Lần nhập gần nhất")}</b> ·{" "}
          {t("Added", "Thêm mới")} {stats.added} · {t("Updated", "Cập nhật")}{" "}
          {stats.updated} · {t("Unchanged", "Giữ nguyên")} {stats.unchanged} ·{" "}
          {t("Older versions ignored", "Bỏ qua phiên bản cũ")} {stats.older}
        </p>
      )}
      <SampleFile
        key={revision + "-" + rowCount}
        vi={vi}
        busy={busy || revision === undefined}
        send={(action, batch) => send(action, { batch, revision, rowCount })}
      />

      {withdrawn.length > 0 && (
        <section className="panel ws-box" aria-labelledby={withdrawnHeading}>
          <h2 id={withdrawnHeading}>
            {t("Withdrawn records", "Bản ghi đã rút")} · {withdrawn.length}
          </h2>
          {withdrawn.map((row) => (
            <p className="ws-event" key={row.source + row.id}>
              {row.source === "ticket" ? "Ticket" : "SOP"} ·{" "}
              <code>{row.id}</code> · v{row.version}
            </p>
          ))}
        </section>
      )}

      <section className="panel ws-box ws-stack">
        <h2>{t("Review a pair", "Đối chiếu hai bản ghi")}</h2>
        <p role="status">
          {t("Pending", "Chờ liên kết")} · {tickets.length} ticket ·{" "}
          {sops.length} SOP
        </p>
        {(!tickets.length || !sops.length) && (
          <small>
            {t(
              "You need one pending record from each source to link a pair.",
              "Cần một bản ghi đang chờ từ mỗi nguồn để tạo liên kết.",
            )}
          </small>
        )}
        {picker("ticket", tickets)}
        {picker("sop", sops)}
        {ticket && sop && revision !== undefined && (
          <>
            <div className="ws-hint">
              <p>
                <b>{ticket.id}</b> · v{ticket.version} · {ticket.title}
              </p>
              <p>
                <b>{sop.id}</b> · v{sop.version} · {sop.title}
              </p>
            </div>
            <div className="ws-row">
              <input
                id={confirmId}
                type="checkbox"
                checked={confirmed === pair}
                onChange={(e) => setConfirmed(e.target.checked ? pair : "")}
              />
              <label htmlFor={confirmId}>
                {t(
                  "I confirm both records describe the same outcome.",
                  "Tôi xác nhận hai bản ghi thuộc cùng một kết quả.",
                )}
              </label>
            </div>
            <button
              className="btn primary"
              type="button"
              disabled={busy || confirmed !== pair}
              onClick={() => {
                setConfirmed("");
                setCorrection(null);
                send("link", { ticket: ticket.id, sop: sop.id, revision });
              }}
            >
              {t("Link records", "Liên kết bản ghi")}
            </button>
          </>
        )}
      </section>

      <section className="panel ws-box">
        <h2>
          {t("Confirmed links", "Liên kết đã xác nhận")} · {links.length}
        </h2>
        {links.map(({ ticket, sop, linkId }) => {
          const key = JSON.stringify([revision, linkId, ticket, sop]);
          const label = `${ticket} ↔ ${sop}`;
          const edit = correction?.key === key ? correction : null;
          return (
            <div key={key} className="ws-event ws-stack">
              <div className="ws-row">
                <b>
                  Ticket <code>{ticket}</code> ↔ SOP <code>{sop}</code>
                </b>
                <button
                  type="button"
                  className="btn"
                  aria-expanded={!!edit}
                  disabled={!linkId || revision === undefined}
                  aria-label={
                    edit
                      ? t("Cancel", "Hủy")
                      : t(`Unlink ${label}`, `Gỡ liên kết ${label}`)
                  }
                  onClick={() => {
                    setConfirmed("");
                    setCorrection(
                      edit ? null : { key, reason: "", approved: false },
                    );
                  }}
                >
                  {edit ? t("Cancel", "Hủy") : t("Unlink", "Gỡ liên kết")}
                </button>
              </div>
              {edit && (
                <>
                  <label>
                    {t("Reason", "Lý do")}
                    <select
                      name="reason"
                      aria-label={t("Reason", "Lý do")}
                      value={edit.reason}
                      onChange={(e) =>
                        setCorrection({
                          key,
                          reason: e.target.value,
                          approved: false,
                        })
                      }
                    >
                      <option value="">
                        {t("Choose a reason", "Chọn lý do")}
                      </option>
                      {reasons.map(([value, text]) => (
                        <option key={value} value={value}>
                          {text}
                        </option>
                      ))}
                    </select>
                  </label>
                  <div className="ws-row">
                    <input
                      id={unlinkId}
                      type="checkbox"
                      disabled={!edit.reason}
                      checked={edit.approved}
                      onChange={(e) =>
                        setCorrection({ ...edit, approved: e.target.checked })
                      }
                    />
                    <label htmlFor={unlinkId}>
                      {t(
                        `I confirm unlinking ${label}.`,
                        `Tôi xác nhận gỡ liên kết ${label}.`,
                      )}
                    </label>
                  </div>
                  <button
                    type="button"
                    className="btn ws-danger"
                    disabled={busy || !edit.reason || !edit.approved}
                    onClick={() => {
                      setCorrection(null);
                      setConfirmed("");
                      send("unlink", {
                        ticket,
                        sop,
                        linkId,
                        revision,
                        reason: edit.reason,
                      });
                    }}
                  >
                    {t("Confirm unlink", "Xác nhận gỡ")}
                  </button>
                </>
              )}
            </div>
          );
        })}
      </section>

      <section className="panel ws-box">
        <h2>
          {t("Source changes", "Lịch sử thay đổi nguồn")} · {changes.length}
        </h2>
        <small>
          {t(
            "Up to 100 recent changes, newest first.",
            "Tối đa 100 thay đổi gần nhất, mới nhất ở trên.",
          )}
        </small>
        {changes.map(({ source, id, before, after, version, at }) => (
          <div key={JSON.stringify([source, id, version])} className="ws-event">
            <b>
              {source === "ticket" ? "Ticket" : "SOP"} <code>{id}</code> · v
              {version}
            </b>{" "}
            ·{" "}
            <time dateTime={at}>
              {new Date(at).toLocaleString(vi ? "vi-VN" : "en-US")}
            </time>
            <p>
              {t("Before", "Trước")} · {before || t("Withdrawn", "Đã rút")}
            </p>
            <p>
              {t("After", "Sau")} · {after || t("Withdrawn", "Đã rút")}
            </p>
          </div>
        ))}
      </section>

      <section className="panel ws-box">
        <h2>
          {t("Unlink history", "Lịch sử gỡ liên kết")} · {history.length}
        </h2>
        <small>
          {t(
            "Up to 100 recent corrections, newest first.",
            "Tối đa 100 lần gỡ gần nhất, mới nhất ở trên.",
          )}
        </small>
        {history.map(({ ticket, sop, at, reason }, i) => (
          <p className="ws-event" key={i}>
            <code>{ticket}</code> ↔ <code>{sop}</code> ·{" "}
            {reason === "source_changed"
              ? t(
                  "Source changed · unlinked automatically",
                  "Nguồn thay đổi · tự động gỡ liên kết",
                )
              : (reasons.find(([value]) => value === reason)?.[1] ??
                t("Unknown reason", "Chưa rõ lý do"))}{" "}
            ·{" "}
            <time dateTime={at}>
              {new Date(at).toLocaleString(vi ? "vi-VN" : "en-US")}
            </time>
          </p>
        ))}
      </section>
    </fieldset>
  );
}
