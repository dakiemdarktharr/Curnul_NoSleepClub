import { useRef, useState } from "react";
import { Download, FileCheck2 } from "lucide-react";
import type { Credential, Item } from "../shared/work";
import {
  reference,
  exportable,
  readWallet,
  maxWalletEntries,
} from "../shared/wallet";

function Warning({ vi }: { vi: boolean }) {
  return (
    <p className="ws-hint">
      {vi
        ? "Bản sao giả lập chưa ký. Không chứng minh danh tính hoặc hiệu lực hiện tại. Tệp đã tải không tự cập nhật khi quyền bị thu hồi."
        : "Unsigned sample copy. It cannot prove identity or current validity. Downloaded files do not update when permission is revoked."}
    </p>
  );
}
function Preview({ vi, rows }: { vi: boolean; rows: Credential[] }) {
  const roles = vi
    ? {
        approve: "Phê duyệt",
        test: "Kiểm thử",
        detect: "Phát hiện",
        write: "Viết",
      }
    : {
        approve: "Approved",
        test: "Tested",
        detect: "Detected",
        write: "Wrote",
      };
  return (
    <ol>
      {rows.map((c, i) => (
        <li key={i}>
          {c.name} · {roles[c.role]} · v{c.version}
        </li>
      ))}
    </ol>
  );
}
export function WalletExport({
  vi,
  items,
  uid,
  send,
}: {
  vi: boolean;
  items: Item[];
  uid: string;
  send: (action: string, input: Record<string, unknown>) => void;
}) {
  const t = (a: string, b: string) => (vi ? b : a);
  const [picks, setPicks] = useState<string[]>([]);
  const candidates = items.filter((i) => exportable(i, uid));
  const key = (i: Item) => JSON.stringify(reference(i));
  const selected = candidates.filter((i) => picks.includes(key(i)));
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Take your credentials with you", "Mang theo chứng nhận")}</h2>
      <p>
        {t(
          "Download before leaving your team. Only your name, role and version travel with each record. Sharing with viewers is optional.",
          "Tải trước khi rời nhóm. Mỗi chứng nhận chỉ gồm tên, vai trò và phiên bản. Bạn có thể tải mà không chia sẻ với người xem.",
        )}
      </p>
      {!candidates.length ? (
        <small>
          {t(
            "No exportable credentials yet. Review, contributor consent and export permission are required.",
            "Chưa có chứng nhận đủ điều kiện. Cần xác minh, nhận ghi công và quyền xuất.",
          )}
        </small>
      ) : (
        <>
          <b>{t("Choose up to 50 contributions", "Chọn tối đa 50 đóng góp")}</b>
          {candidates.map((i) => (
            <div className="ws-row" key={i.id}>
              <input
                type="checkbox"
                id={"wallet-" + i.id}
                checked={selected.includes(i)}
                disabled={
                  !selected.includes(i) && selected.length >= maxWalletEntries
                }
                onChange={(e) =>
                  setPicks(
                    e.target.checked
                      ? [...picks, key(i)]
                      : picks.filter((id) => id !== key(i)),
                  )
                }
              />
              <label htmlFor={"wallet-" + i.id}>
                {i.title} · v{i.version}
              </label>
            </div>
          ))}
          {!!selected.length && (
            <>
              <b>{t("File preview", "Xem trước nội dung tệp")}</b>
              <Preview
                vi={vi}
                rows={selected.map((i) => ({
                  name: i.author,
                  role: i.role,
                  version: i.version,
                }))}
              />
            </>
          )}
          <Warning vi={vi} />
          <button
            className="btn primary"
            disabled={!selected.length || selected.length !== picks.length}
            onClick={() => {
              send("wallet", { selection: selected.map(reference) });
              setPicks([]);
            }}
          >
            <Download size={16} />
            {t("Download selected", "Tải các mục đã chọn")}
          </button>
        </>
      )}
      <a href="#wallet">
        {t("Open a saved copy on this device", "Mở bản đã lưu trên thiết bị")}
      </a>
    </section>
  );
}

export function WalletReader({
  vi,
  toggle,
}: {
  vi: boolean;
  toggle: () => void;
}) {
  const t = (a: string, b: string) => (vi ? b : a);
  const [rows, setRows] = useState<Credential[]>([]);
  const [invalid, setInvalid] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  function clear() {
    version.current++;
    setRows([]);
    setInvalid(false);
    if (file.current) file.current.value = "";
  }
  async function read(input?: File) {
    clear();
    const request = version.current;
    if (!input) return;
    try {
      if (input.size > 65536 || !input.size) throw Error();
      const records = readWallet(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await input.arrayBuffer(),
        ),
      );
      if (request === version.current) setRows(records);
    } catch {
      if (request === version.current) setInvalid(true);
    }
  }
  return (
    <div role="main" className="ws" lang={vi ? "vi" : "en"}>
      <div className="ws-auth ws-wide ws-stack">
        <div className="ws-row">
          <a href="#workspace">← Curnul</a>
          <button className="btn" onClick={toggle}>
            {vi ? "EN" : "VI"}
          </button>
        </div>
        <section className="panel ws-box ws-stack">
          <FileCheck2 size={30} color="var(--green)" />
          <h1>{t("Saved credentials", "Chứng nhận đã lưu")}</h1>
          <p>
            {t(
              "This page reads a Curnul JSON file on this device without uploading it. No account is needed.",
              "Trang này đọc tệp JSON của Curnul ngay trên thiết bị, không tải tệp lên máy chủ. Không cần tài khoản.",
            )}
          </p>
          <Warning vi={vi} />
          <label>
            {t("Credential file", "Tệp chứng nhận")}
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void read(e.target.files?.[0])}
            />
          </label>
          {invalid && (
            <p role="alert">
              {t(
                "Choose a valid Curnul JSON file up to 64 KiB.",
                "Chọn tệp JSON Curnul hợp lệ, tối đa 64 KiB.",
              )}
            </p>
          )}
          {rows.length > 0 && (
            <>
              <Preview vi={vi} rows={rows} />
              <button className="btn" onClick={clear}>
                {t("Clear preview", "Xóa bản xem trước")}
              </button>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
