import { useEffect, useRef, useState } from "react";
import { openReceipt } from "../shared/receipt";
import { receiptKeys } from "../shared/receiptKeys";
import type { ResponseData, WorkspaceData } from "../shared/session";
import type { Credential } from "../shared/work";

type Pass = { credential: Credential; token: string; expires: number };
type Outcome =
  "reading" | "invalid" | "checking" | "unknown" | "offline" | { at: number };

export function StatusChecker({
  data,
  vi,
  busy,
  refreshSession,
}: {
  refreshSession: () => void;
  data: WorkspaceData;
  vi: boolean;
  busy: boolean;
}) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [pass, setPass] = useState<Pass | null>(null);
  const [outcome, setOutcome] = useState<Outcome | null>(null);
  const pending = useRef<AbortController | null>(null);
  const online = useRef<AbortController | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const clock = (at: number) =>
    new Date(at).toLocaleString(vi ? "vi-VN" : "en-GB");
  function clear() {
    pending.current?.abort();
    pending.current = null;
    online.current = null;
    setPass(null);
    setOutcome(null);
    if (input.current) input.current.value = "";
  }
  useEffect(() => {
    clear();
    const dismiss = () => {
      if (document.hidden) clear();
    };
    document.addEventListener("visibilitychange", dismiss);
    return () => {
      pending.current?.abort();
      document.removeEventListener("visibilitychange", dismiss);
    };
  }, []);
  useEffect(() => {
    // The mobile file picker may trigger a background refresh on return.
    // Keep local verification alive but discard the previous online answer.
    online.current?.abort();
    online.current = null;
    setOutcome((old) => (old === "reading" || old === "invalid" ? old : null));
  }, [data, busy]);
  useEffect(() => {
    if (!outcome || typeof outcome !== "object" || !pass) return;
    const timer = setTimeout(
      () => setOutcome(null),
      Math.min(60000, Math.max(0, pass.expires - outcome.at)),
    );
    return () => clearTimeout(timer);
  }, [outcome, pass]);

  async function read(file?: File) {
    clear();
    if (!file) return;
    const ctl = new AbortController();
    pending.current = ctl;
    setOutcome("reading");
    try {
      if (!file.size || file.size > 65536) throw Error();
      const result = await openReceipt(
        new TextDecoder("utf-8", { fatal: true }).decode(
          await file.arrayBuffer(),
        ),
        receiptKeys,
      );
      if (!result.signed || !result.status) throw Error();
      if (ctl.signal.aborted) return;
      setPass({ ...result.status, credential: result.credentials[0] });
      setOutcome(null);
    } catch {
      if (!ctl.signal.aborted) setOutcome("invalid");
    }
  }
  async function check() {
    if (!pass || busy || outcome === "checking") return;
    pending.current?.abort();
    const ctl = new AbortController();
    pending.current = ctl;
    online.current = ctl;
    setOutcome("checking");
    try {
      const response = await fetch("/api/workspace", {
        method: "POST",
        credentials: "same-origin",
        cache: "no-store",
        redirect: "error",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "checkStatus",
          actorId: data.actor.id,
          sessionTag: data.sessionTag,
          token: pass.token,
        }),
        signal: AbortSignal.any([ctl.signal, AbortSignal.timeout(20000)]),
      });
      if (ctl.signal.aborted) return;
      if (response.status === 401 || response.status === 403) {
        clear();
        refreshSession();
        return;
      }
      if (!response.ok) throw Error();
      const result: ResponseData = await response.json();
      if (ctl.signal.aborted) return;
      if (!result.ok || result.statusCheck === undefined) throw Error();
      const r = result.statusCheck;
      const c = pass.credential;
      if (
        !r ||
        r.expires !== pass.expires ||
        !Number.isSafeInteger(r.checkedAt) ||
        r.checkedAt >= pass.expires ||
        r.credential.name !== c.name ||
        r.credential.role !== c.role ||
        r.credential.version !== c.version
      ) {
        setOutcome("unknown");
        return;
      }
      setOutcome({ at: r.checkedAt });
    } catch {
      if (!ctl.signal.aborted) setOutcome("offline");
    }
  }
  const roles = vi
    ? {
        detect: "Phát hiện",
        write: "Viết",
        test: "Kiểm thử",
        approve: "Phê duyệt",
      }
    : {
        detect: "Detected",
        write: "Wrote",
        test: "Tested",
        approve: "Approved",
      };
  return (
    <section className="panel ws-box ws-stack">
      <h2>{t("Check shared status", "Kiểm tra chia sẻ")}</h2>
      <label hidden={!!pass} style={pass ? { display: "none" } : undefined}>
        {t("Signed 7-day pass", "Thẻ 7 ngày đã ký")}
        <input
          ref={input}
          type="file"
          accept=".json,application/json"
          onChange={(e) => void read(e.target.files?.[0])}
        />
      </label>
      {pass && (
        <>
          <strong>
            {pass.credential.name} · {roles[pass.credential.role]} · v
            {pass.credential.version}
          </strong>
          <small>
            {t("Check by", "Hạn tra cứu")} · {clock(pass.expires)}
          </small>
          <small>
            {t(
              "Checking sends only the random code with your session. The file stays on this device.",
              "Khi tra cứu, chỉ mã ngẫu nhiên được gửi cùng phiên đăng nhập. Tệp vẫn ở trên thiết bị.",
            )}
          </small>
          <div className="ws-row">
            <button
              type="button"
              className="btn primary"
              disabled={busy || outcome === "checking"}
              onClick={() => void check()}
            >
              {t("Check now", "Tra cứu ngay")}
            </button>
            <button type="button" className="btn" onClick={clear}>
              {t("Clear pass", "Xóa thẻ khỏi màn hình")}
            </button>
          </div>
        </>
      )}
      {outcome && (
        <div
          role="status"
          className={typeof outcome === "object" ? "ws-hint" : "ws-event"}
        >
          {typeof outcome === "object"
            ? t("Shared at check time", "Đang chia sẻ khi tra cứu") +
              " · " +
              clock(outcome.at)
            : outcome === "invalid"
              ? t(
                  "Choose a verifiable 7-day pass. Private copies cannot be checked online.",
                  "Chọn thẻ 7 ngày có chữ ký xác minh được. Bản tải riêng không hỗ trợ tra cứu.",
                )
              : outcome === "unknown"
                ? t(
                    "Sharing could not be confirmed. Check the pass, workspace and access.",
                    "Chưa xác nhận được chia sẻ. Kiểm tra thẻ, nhóm và quyền xem.",
                  )
                : outcome === "offline"
                  ? t(
                      "Check unavailable. Refresh and try again.",
                      "Không thể tra cứu. Tải lại và thử lại.",
                    )
                  : outcome === "reading"
                    ? t("Verifying locally…", "Đang kiểm tra tại thiết bị…")
                    : t("Checking…", "Đang tra cứu…")}
        </div>
      )}
    </section>
  );
}
