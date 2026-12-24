import { SavedProfile } from "./SavedProfile";
import { ScopeName } from "./Projects";
import { privacyFindings } from "../shared/privacy";
import { BlockedCredential } from "./Privacy";
import type { WorkspaceData } from "../shared/session";
import { useRef, useState } from "react";
import { Download, FileCheck2 } from "lucide-react";
import type { Credential, Item } from "../shared/work";
import { openReceipt } from "../shared/receipt";
import { receiptKeys } from "../shared/receiptKeys";
import { reference, exportable, maxWalletEntries } from "../shared/wallet";

function Notice({
  vi,
  mode,
}: {
  vi: boolean;
  mode: "signing" | "verified" | "unsigned";
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  return (
    <div className="ws-hint" role="status">
      <strong>
        {mode === "verified"
          ? t("Curnul signature verified", "Đã xác minh chữ ký Curnul")
          : mode === "signing"
            ? t("Signed batch download", "Tệp tải theo lô có chữ ký")
            : t("Unsigned sample copy", "Bản sao giả lập chưa ký")}
      </strong>
      <p>
        {mode === "unsigned"
          ? t(
              "Anyone can edit this copy. Its origin and integrity are unverified.",
              "Bất kỳ ai cũng có thể sửa tệp này. Chưa xác minh nguồn gốc và tính toàn vẹn.",
            )
          : t(
              "The signature only checks the integrity of the synthetic records.",
              "Chữ ký chỉ dùng để kiểm tra tính toàn vẹn của dữ liệu giả lập.",
            )}{" "}
        {t(
          "This file cannot prove identity, employment or current status. It does not update after revocation.",
          "Tệp không chứng minh danh tính, quan hệ lao động hay hiệu lực hiện tại. Tệp không tự cập nhật khi quyền bị thu hồi.",
        )}
      </p>
    </div>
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
  projects,
  vi,
  items,
  uid,
  send,
  signing,
}: {
  vi: boolean;
  items: Item[];
  projects: WorkspaceData["projects"];
  uid: string;
  signing: boolean;
  send: (action: string, input: Record<string, unknown>) => void;
}) {
  const t = (a: string, b: string) => (vi ? b : a);
  const [portable, setPortable] = useState(false);
  const [picks, setPicks] = useState<string[]>([]);
  const eligible = items.filter((i) => exportable(i, uid));
  const candidates = eligible.filter((i) => !privacyFindings(i.author).length);
  const blocked = eligible.length !== candidates.length;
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
      <Notice vi={vi} mode={signing ? "signing" : "unsigned"} />
      {signing && (
        <small>
          {t(
            "The batch file also includes its format, signing key ID and Ed25519 signature for verification on this device.",
            "Tệp tải theo lô còn có thông tin định dạng, mã khóa ký và chữ ký Ed25519 để kiểm tra ngay trên thiết bị.",
          )}
        </small>
      )}
      {blocked && <BlockedCredential vi={vi} />}
      {!candidates.length ? (
        !blocked && (
          <small>
            {t(
              "No exportable credentials yet. Review, contributor consent and export permission are required.",
              "Chưa có chứng nhận đủ điều kiện. Cần xác minh, nhận ghi công và quyền xuất.",
            )}
          </small>
        )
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
                {i.title} · v{i.version} ·{" "}
                <ScopeName
                  vi={vi}
                  projects={projects}
                  projectId={i.projectId}
                />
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
          {signing && (
            <label className="portable-choice">
              <input
                type="checkbox"
                checked={portable}
                onChange={(e) => setPortable(e.target.checked)}
              />
              <span>
                {t(
                  "Sign each entry too, so I can save it separately later",
                  "Ký thêm từng mục để tôi có thể tách riêng sau này",
                )}
              </span>
            </label>
          )}
          <button
            className="btn primary"
            disabled={!selected.length || selected.length !== picks.length}
            onClick={() => {
              send("wallet", {
                selection: selected.map(reference),
                ...(signing && portable ? { portable: true } : {}),
              });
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
  const [result, setResult] = useState<
    | Awaited<ReturnType<typeof openReceipt>>
    | "reading"
    | "unsupported"
    | "invalid"
    | "badSignature"
    | null
  >(null);
  const file = useRef<HTMLInputElement>(null);
  const version = useRef(0);
  function clear() {
    version.current++;
    setResult(null);
    if (file.current) file.current.value = "";
  }
  async function read(input?: File) {
    clear();
    const request = version.current;
    if (!input) return;
    setResult("reading");
    try {
      if (input.size > 65536 || !input.size) throw Error();
      const bytes = await input.arrayBuffer();
      if (request !== version.current) return;
      const raw = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
      const receipt = await openReceipt(raw, receiptKeys);
      if (request === version.current) setResult(receipt);
    } catch (error) {
      if (request !== version.current) return;
      const message = error instanceof Error ? error.message : "";
      setResult(
        message === "UNSUPPORTED"
          ? "unsupported"
          : message === "INVALID_RECEIPT"
            ? "badSignature"
            : "invalid",
      );
    }
  }
  return (
    <div role="main" className="ws" lang={vi ? "vi" : "en"}>
      <div className="ws-auth ws-wide ws-stack saved-reader">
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
          <label>
            {t("Credential file", "Tệp chứng nhận")}
            <input
              ref={file}
              type="file"
              accept=".json,application/json"
              onChange={(e) => void read(e.target.files?.[0])}
            />
          </label>
          {result === "reading" && (
            <p role="status">
              {t(
                "Checking file on this device…",
                "Đang kiểm tra tệp trên thiết bị…",
              )}
            </p>
          )}
          {result === "unsupported" && (
            <p role="alert" className="ws-error">
              {t(
                "This browser cannot verify the signature. Open the file in a browser that supports verification.",
                "Trình duyệt này không thể kiểm tra chữ ký. Hãy mở tệp bằng trình duyệt hỗ trợ xác minh.",
              )}
            </p>
          )}
          {result === "badSignature" && (
            <p role="alert" className="ws-error">
              {t(
                "Invalid file or unrecognized signature. No credentials are displayed.",
                "Tệp không hợp lệ hoặc không xác minh được chữ ký. Không hiển thị chứng nhận.",
              )}
            </p>
          )}
          {result === "invalid" && (
            <p role="alert">
              {t(
                "Choose a valid Curnul JSON file up to 64 KiB.",
                "Chọn tệp JSON Curnul hợp lệ, tối đa 64 KiB.",
              )}
            </p>
          )}
          {result && typeof result === "object" && (
            <>
              <Notice vi={vi} mode={result.signed ? "verified" : "unsigned"} />
              <SavedProfile
                key={version.current}
                vi={vi}
                rows={result.credentials}
                singles={result.singles}
              />
              {result.status && (
                <p>
                  {t("Online check deadline", "Hạn tra cứu trực tuyến")} ·{" "}
                  {new Date(result.status.expires).toLocaleString(
                    vi ? "vi-VN" : "en-GB",
                  )}
                  .{" "}
                  {t(
                    "Authorized viewers can check sharing in the original workspace.",
                    "Người có quyền xem có thể kiểm tra chia sẻ tại nhóm đã cấp thẻ.",
                  )}
                </p>
              )}
            </>
          )}
          {result && (
            <button className="btn" type="button" onClick={clear}>
              {t("Clear preview", "Xóa bản xem trước")}
            </button>
          )}
        </section>
      </div>
    </div>
  );
}
