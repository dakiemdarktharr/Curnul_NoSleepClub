import { MemberAccess, TeamReviewActivity } from "./MemberAccess";
import { dependencyIndex } from "./dependencyPath";
import {
  ReviewDependencies,
  DependencySummary,
  dependencyAudit,
  needsReviewAgain,
} from "./ReviewDependencies";
import { StatusChecker } from "./StatusChecker";
import { sendWorkspace } from "./sendWorkspace";
import { BlockedCredential, PrivacyField, safeToSend } from "./Privacy";
import { privacyFindings } from "../shared/privacy";
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  ArrowLeft,
  Globe2,
  KeyRound,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Plus,
  Users,
} from "lucide-react";
import type { WorkspaceData, ResponseData } from "../shared/session";
import { useOrganizationLogin } from "./organization";
import type { Item, WorkAction } from "../shared/work";
import "./workspace.css";

type Props = { vi: boolean; onDemo: () => void; toggleLanguage: () => void };
type Auth = "login" | "register" | "join" | "recover";
import type { ImportStats } from "../shared/import";
import AssessmentPanel from "./Assessment";
import Account from "./Account";
import { RecoverForm } from "./Recovery";
import { LoginFactor } from "./TwoStep";
import Activity from "./Activity";
import { WalletExport } from "./Wallet";
import { PrivacyTasks } from "./PrivacyCaseList";
import PrivacyInventory from "./PrivacyInventory";
import RecordInsights from "./RecordInsights";
import WorkspaceStats from "./WorkspaceStats";
import PilotControls, { auditLabels } from "./PilotControls";
import Nominations from "./Nominations";
import Intake from "./Intake";
import CostComparison from "./CostComparison";
import { StorageUsage } from "./StorageUsage";
import { Recognition } from "./Recognition";
import ReviewOutcomes from "./ReviewOutcomes";
import { flushSync } from "react-dom";
import { ReplySummary, SlotReply, SlotNotices } from "./SlotReplies";
import ReviewPlanner from "./ReviewPlanner";
import Availability, {
  confirmManual,
  useAvailabilityClock,
} from "./Availability";
import { fresh, permits } from "../shared/availability";
import {
  covers,
  hasAmount,
  ItemAmount,
  LimitSummary,
  useLimitExpiry,
} from "./ReviewLimits";
import { PairQueue } from "./PairQueue";
import { CosignTasks } from "./CosignTasks";
import Projects, {
  canContribute,
  memberRole,
  ProjectSelect,
  projectValue,
  ScopeName,
} from "./Projects";
type Panel =
  | "account"
  | "assessment"
  | "profile"
  | "intake"
  | "items"
  | "members"
  | "projects"
  | "costs"
  | "reviewReport"
  | "availability"
  | "planner"
  | "audit"
  | "vnpt";

const appealReasons = ["role", "evidence", "procedure"] as const;
type AppealReason = NonNullable<Item["appeal"]>["reason"];
function reasonLabel(reason: string, vi: boolean) {
  switch (reason) {
    case "role":
      return vi ? "Vai trò đóng góp" : "Contribution role";
    case "evidence":
      return vi ? "Bằng chứng" : "Evidence";
    case "procedure":
      return vi ? "Quy trình xét duyệt" : "Review procedure";
    default:
      return vi ? "Không rõ lý do" : "Reason unavailable";
  }
}

function AppealForm({
  vi,
  send,
}: {
  vi: boolean;
  send: (reason: AppealReason) => void;
}) {
  const [reason, setReason] = useState("");
  const selected = appealReasons.find((key) => key === reason);
  const label = vi ? "Lý do đề nghị xem lại" : "Appeal reason";
  return (
    <form
      className="ws-appeal"
      onSubmit={(event) => {
        event.preventDefault();
        if (selected) send(selected);
      }}
    >
      <small>
        {vi
          ? "Bạn có thể đề nghị một người khác xem lại phiên bản này một lần, không cần sửa nội dung."
          : "You can ask a different reviewer to reconsider this version once without changing its content."}
      </small>
      <div className="ws-row">
        <label>
          {label}
          <select
            name="reason"
            aria-label={label}
            value={reason}
            onChange={(event) => setReason(event.target.value)}
            required
          >
            <option value="">{vi ? "Chọn lý do" : "Choose a reason"}</option>
            {appealReasons.map((key) => (
              <option key={key} value={key}>
                {reasonLabel(key, vi)}
              </option>
            ))}
          </select>
        </label>
        <button className="btn" type="submit" disabled={!selected}>
          {vi ? "Đề nghị xem lại độc lập" : "Request independent review"}
        </button>
      </div>
    </form>
  );
}

export default function Workspace({ vi, onDemo, toggleLanguage }: Props) {
  const t = (en: string, vn: string) => (vi ? vn : en);
  const [stats, setStats] = useState<ImportStats>();
  const [snapshotAt, setSnapshotAt] = useState(Date.now);
  const [clockOffset, setClockOffset] = useState(0);
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [mode, setMode] = useState<Auth>("login");
  const [panel, setPanel] = useState<Panel>("items");
  const activePanel = useRef<Panel>("items");
  activePanel.current = panel;
  const comparisonOpen = useRef(false);
  const trialStopped = useRef(false);
  comparisonOpen.current = panel === "assessment" && !!data?.trial;
  const [loading, setLoading] = useState(true);
  const organization = useOrganizationLogin(
    !loading && !data && mode === "login",
  );
  const firstState = useRef(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [invite, setInvite] = useState("");
  const [recoveryCode, setRecoveryCode] = useState("");
  const [totpSecret, setTotpSecret] = useState("");
  const recoveryEpoch = useRef(0);
  const hideRecovery = useCallback(() => {
    recoveryEpoch.current++;
    setRecoveryCode("");
    setTotpSecret("");
  }, []);
  const [answer, setAnswer] = useState("");
  const [feedback, setFeedback] = useState<string | { signedOut: string }>("");
  const lock = useRef(false);
  const refreshPending = useRef(false);
  const pilotEpoch = useRef(0);
  const workspaceRoot = useRef<HTMLDivElement>(null);
  const notice = useRef<HTMLDivElement>(null);
  const identity = useRef<{ actorId: string; sessionTag: string } | null>(null);
  const logoutIdentity = useRef(identity.current);
  const channel = useRef<BroadcastChannel | null>(null);
  const mounted = useRef(false);
  const stale = useRef(false);
  const retry = useRef<{ body: string; id: string } | null>(null);
  const errors: Record<string, string> = {
    SIGN_OUT_CHANGED: t(
      "Member details changed. Review the updated list before confirming again.",
      "Thông tin thành viên đã thay đổi. Kiểm tra danh sách mới trước khi xác nhận lại.",
    ),
    SIGN_OUT_UNCONFIRMED: t(
      "Sign-out unconfirmed. Check the audit log before deciding whether to try again.",
      "Chưa xác nhận được kết quả đăng xuất. Kiểm tra nhật ký trước khi quyết định có thử lại hay không.",
    ),
    MEMBER_UNCONFIRMED: t(
      "The response was lost. Check the refreshed member list before trying again.",
      "Chưa nhận được phản hồi. Kiểm tra danh sách thành viên vừa tải lại trước khi thử lại.",
    ),
    MEMBER_CHANGED: t(
      "Membership or review activity changed. Check the latest details before trying again.",
      "Quyền hoặc tình trạng duyệt đã thay đổi. Kiểm tra thông tin mới trước khi thử lại.",
    ),
    APPEAL_SOURCE: t(
      "The original pair is unavailable or has been superseded. Check with the owner before requesting a new nomination.",
      "Cặp nguồn ban đầu không còn khả dụng hoặc đã được thay thế. Hãy trao đổi với chủ nhóm trước khi đề nghị được đề cử lại.",
    ),
    PASS_UNCONFIRMED: t(
      "Pass issuance unconfirmed. Your previous pass may have been replaced. Refresh and issue another if needed.",
      "Chưa xác nhận được việc cấp thẻ. Thẻ cũ có thể đã bị thay. Tải lại và cấp thẻ khác nếu cần.",
    ),
    STOP_UNCONFIRMED: t(
      "The stop was not confirmed. Check the comparison status before continuing.",
      "Chưa xác nhận được yêu cầu dừng. Kiểm tra trạng thái so sánh trước khi tiếp tục.",
    ),
    TRIAL_CHANGED: t(
      "The comparison changed. Check the refreshed status before continuing.",
      "Bài so sánh đã thay đổi. Kiểm tra trạng thái vừa tải lại trước khi tiếp tục.",
    ),
    TRIAL_UNCONFIRMED: t(
      "The result of your action is unknown. Check the current case before trying again.",
      "Chưa xác nhận được kết quả. Hãy kiểm tra tình huống hiện tại trước khi thử lại.",
    ),
    PILOT_LOCKED: t(
      "The pilot lock blocked this action. Check the current workspace settings.",
      "Khóa thử nghiệm đã chặn thao tác này. Hãy kiểm tra cài đặt hiện tại của không gian.",
    ),
    PILOT_CAPACITY: t(
      "Storage limit reached. The change was not saved. Check the current lock and ask the operator to free space before trying again.",
      "Đã hết dung lượng. Thay đổi chưa được lưu. Kiểm tra trạng thái khóa và liên hệ người vận hành để giải phóng dung lượng trước khi thử lại.",
    ),
    PILOT_CHANGED: t(
      "The workspace changed. Check the refreshed pilot settings before trying again.",
      "Không gian đã thay đổi. Kiểm tra cài đặt thử nghiệm vừa tải lại trước khi thử lại.",
    ),
    PILOT_UNCONFIRMED: t(
      "The pilot change could not be confirmed. Check the current lock before trying again.",
      "Chưa xác nhận được thay đổi. Hãy kiểm tra trạng thái khóa trước khi thử lại.",
    ),
    FEED_UNAVAILABLE: t(
      "GitHub samples unavailable. Neither source was imported. Try again.",
      "Không lấy được mẫu từ GitHub. Chưa nhập nguồn nào. Hãy thử lại.",
    ),
    FEED_CAPACITY: t(
      "Import failed. Check affected shares and manually unlink withdrawn records before retrying.",
      "Không đủ dung lượng để nhập. Kiểm tra chứng nhận đang chia sẻ và gỡ thủ công cặp có nguồn đã rút trước khi thử lại.",
    ),
    COST_STALE: t(
      "Scenario changed. Compare the latest revision before saving.",
      "Kịch bản đã đổi. Đối chiếu bản mới nhất trước khi lưu.",
    ),
    COST_UNCONFIRMED: t(
      "Save unconfirmed. Check the latest revision.",
      "Chưa xác nhận lưu. Kiểm tra phiên bản mới nhất.",
    ),
    FEED_STALE: t(
      "The inbox changed and has been refreshed. Review the source changes before importing again.",
      "Dữ liệu nguồn đã thay đổi và được tải lại. Kiểm tra thay đổi trước khi nhập lại.",
    ),
    FEED_CONFLICT: t(
      "The import conflicted with existing data. Check the refreshed records for different content at the same version before retrying.",
      "Dữ liệu nhập xung đột với bản ghi hiện có. Hãy kiểm tra các bản ghi vừa tải lại xem có cùng phiên bản nhưng khác nội dung trước khi thử lại.",
    ),
    FEED_UNCONFIRMED: t(
      "Import unconfirmed. Check the last successful pull and current records before retrying.",
      "Chưa xác nhận được kết quả nhập. Hãy kiểm tra lần lấy thành công gần nhất và bản ghi hiện tại trước khi thử lại.",
    ),
    TOTP_UNCONFIRMED: t(
      "Two-step verification change unconfirmed. Check your account before retrying.",
      "Chưa xác nhận được thay đổi xác thực hai bước. Hãy kiểm tra tài khoản trước khi thử lại.",
    ),
    TOTP_UNAVAILABLE: t(
      "Two-step verification is unavailable on this server.",
      "Máy chủ chưa hỗ trợ xác thực hai bước.",
    ),
    TOTP_SETUP: t(
      "Check your recovery code expiry and restart setup in this session.",
      "Kiểm tra hạn của mã khôi phục và thiết lập lại trong phiên này.",
    ),
    TOTP_INVALID: t(
      "Check your password or enter a fresh code from the authenticator. Each code can be used only once.",
      "Kiểm tra mật khẩu hoặc nhập mã mới từ ứng dụng xác thực. Mỗi mã chỉ dùng được một lần.",
    ),
    RECOVERY_PASSWORD: t(
      "Choose a new password different from your old password and recovery code.",
      "Hãy chọn mật khẩu mới khác mật khẩu cũ và mã khôi phục.",
    ),
    INVALID_RECOVERY: t(
      "Recovery failed. Check the workspace, name, recovery code and new password.",
      "Không thể khôi phục. Hãy kiểm tra mã không gian, tên, mã khôi phục và mật khẩu mới.",
    ),
    RECOVERY_CHANGED: t(
      "Recovery settings changed. Check the updated account before trying again.",
      "Cài đặt khôi phục đã thay đổi. Kiểm tra lại tài khoản trước khi thử lại.",
    ),
    RECOVERY_UNCONFIRMED: t(
      "Recovery code generation unconfirmed. Check your account and generate a replacement if needed.",
      "Chưa xác nhận được việc tạo mã khôi phục. Hãy kiểm tra tài khoản và tạo mã thay thế nếu cần.",
    ),
    PASSWORD_UNCONFIRMED: t(
      "Password change unconfirmed. Check sign-in before retrying.",
      "Chưa xác nhận được việc đổi mật khẩu. Hãy kiểm tra đăng nhập trước khi thử lại.",
    ),
    REVOCATION_UNCONFIRMED: t(
      "Revocation unconfirmed. Check sign-in and refresh the list before retrying.",
      "Chưa xác nhận được việc thu hồi. Hãy kiểm tra đăng nhập và tải lại danh sách trước khi thử lại.",
    ),
    PASSWORD_INVALID: t(
      "Check your current password.",
      "Hãy kiểm tra mật khẩu hiện tại.",
    ),
    PASSWORD_LIMITED: t(
      "Too many attempts. Wait five minutes before trying again.",
      "Bạn đã thử quá nhiều lần. Hãy chờ năm phút rồi thử lại.",
    ),
    SENSITIVE_CONTENT: t(
      "Sensitive content detected. Remove personal or internal details and try again.",
      "Phát hiện dữ liệu nhạy cảm. Hãy bỏ thông tin cá nhân hoặc nội bộ rồi thử lại.",
    ),
    INVALID_INPUT: t(
      "Check the fields and use fictional examples only.",
      "Kiểm tra các trường và chỉ dùng dữ liệu giả.",
    ),
    INVALID_LOGIN: t(
      "Check the workspace code, name, password and any verification code. Use a fresh code each time.",
      "Kiểm tra mã không gian, tên, mật khẩu và mã xác thực nếu có. Dùng mã mới cho mỗi lần thử.",
    ),
    INVALID_INVITE: t(
      "The invitation is invalid or expired.",
      "Lời mời không hợp lệ hoặc đã hết hạn.",
    ),
    NAME_TAKEN: t("Choose a different name.", "Tên này đã có người dùng."),
    CAPACITY: t(
      "Workspace capacity reached.",
      "Không gian đã đạt giới hạn lưu trữ hoặc tài khoản.",
    ),
    FORBIDDEN: t(
      "Permission denied. Refresh to check your role.",
      "Không đủ quyền. Tải lại để kiểm tra vai trò.",
    ),
    UNAUTHORIZED: t(
      "Session expired. Sign in again.",
      "Phiên hết hạn. Vui lòng đăng nhập lại.",
    ),
    CONFLICT: t(
      "Another change occurred. Refresh before trying again.",
      "Có thay đổi khác. Tải lại trước khi thử lại.",
    ),
    NOT_FOUND: t("Record unavailable.", "Bản ghi không còn khả dụng."),
    SELF_REVIEW: t(
      "A different reviewer is required.",
      "Cần người khác duyệt.",
    ),
    DEPENDENCY_BLOCKED: t(
      "A prerequisite is unresolved. Ask the workspace owner to check.",
      "Còn điều kiện chưa hoàn tất. Hãy nhờ chủ nhóm kiểm tra.",
    ),
    STALE_VERSION: t(
      "Version changed. Refresh to review it.",
      "Phiên bản đã đổi. Tải lại để kiểm tra.",
    ),
    INVALID_STATE: t(
      "This action is unavailable in the current state.",
      "Không thể thực hiện ở trạng thái này.",
    ),
    RATE_LIMITED: t(
      "Too many attempts. Try again later.",
      "Đã thử quá nhiều lần. Vui lòng thử lại sau.",
    ),
    NOT_CONFIGURED: t(
      "This service is not configured.",
      "Dịch vụ chưa được cấu hình.",
    ),
    PROVIDER_ERROR: t(
      "VNPT did not return a result.",
      "VNPT chưa trả kết quả.",
    ),
    SWITCH_FAILED: t(
      "Could not switch workspace. Check the code and your access. Sign in again if needed.",
      "Chưa chuyển được nhóm. Kiểm tra mã và quyền truy cập. Đăng nhập lại nếu cần.",
    ),
    LOGOUT_FAILED: t(
      "Sign-out could not be confirmed. Retry before leaving this device.",
      "Chưa xác nhận đăng xuất. Thử lại trước khi rời thiết bị.",
    ),
    ACK_UNCONFIRMED: t(
      "Receipt unconfirmed. Check the latest status before retrying.",
      "Chưa rõ phản hồi đã được lưu chưa. Kiểm tra trạng thái mới nhất trước khi thử lại.",
    ),
    PRIVACY_UNCONFIRMED: t(
      "Status update unconfirmed. Scan saved versions again before retrying.",
      "Chưa xác nhận cập nhật trạng thái. Hãy rà lại phiên bản lưu trước khi thử lại.",
    ),
    UNAVAILABLE: t(
      "Server unavailable. Check your connection or open the local demo.",
      "Máy chủ chưa sẵn sàng. Kiểm tra kết nối hoặc mở demo cục bộ.",
    ),
  };
  const request = useCallback(
    async (action: string, input: Record<string, unknown> = {}) => {
      if (lock.current) return false;
      hideRecovery();
      const issuedAt = recoveryEpoch.current;
      const requestedPolicy = pilotEpoch.current;
      const pilotWrite = action === "setPilot" || action === "pilotDecision";
      const refreshing = action === "state";
      const memberSignOut = action === "revokeMemberSessions";
      const membershipWrite =
        action === "setRole" || action === "remove" || memberSignOut;
      const trialWrite = [
        "evaluateCase",
        "saveEvaluationInvoice",
        "releaseTrials",
        "stopTrials",
        "startTrial",
        "takeTrial",
        "submitTrial",
      ].includes(action);
      const backupLogin = action === "login" && !!input.recoveryCode;
      const totpAction = ["beginTotp", "confirmTotp", "disableTotp"].includes(
        action,
      );
      const checksPassword =
        totpAction || action === "changePassword" || action === "issueRecovery";
      const accountMutation =
        totpAction ||
        backupLogin ||
        [
          "issueRecovery",
          "revokeRecovery",
          "recover",
          "changePassword",
          "revokeSession",
          "revokeOthers",
          "revokeInvites",
        ].includes(action);
      if (
        refreshing &&
        identity.current &&
        (activePanel.current === "costs" ||
          activePanel.current === "reviewReport" ||
          activePanel.current === "profile" ||
          activePanel.current === "assessment")
      )
        action = comparisonOpen.current ? "trialState" : activePanel.current;
      lock.current = true;
      // Never keep stale counts visible while a repeat scan is pending or fails.
      if (["revisionPrivacy", "privacyCases", "triagePrivacy"].includes(action))
        setData((previous) =>
          previous?.revisionPrivacy
            ? {
                ...previous,
                revisionPrivacy: undefined,
                privacyCases: undefined,
              }
            : previous,
        );
      setBusy(true);
      setError("");
      setFeedback("");
      setStats(undefined);
      const clear = () => {
        trialStopped.current = false;
        setData(null);
        setInvite("");
        setAnswer("");
        setPanel("items");
        setMode("login");
        identity.current = null;
        retry.current = null;
      };
      const current = identity.current;
      let missingRecord = "";
      let uncertain = "";
      if (action === "logout") {
        if (current) logoutIdentity.current = current;
        clear();
      }
      const session =
        action === "logout"
          ? logoutIdentity.current
          : current && action !== "state"
            ? current
            : {};
      if (action === "invite") setInvite("");
      if (action === "analyze") setAnswer("");
      try {
        const payload = { ...input, action, ...session };
        const workAction = [
          "create",
          "revise",
          "appeal",
          "verify",
          "changes",
          "decline",
          "grant",
          "revoke",
          "share",
          "unshare",
          "withdraw",
          "confirm",
          "export",
        ].includes(action);
        if (workAction) {
          const body = JSON.stringify(payload);
          if (retry.current?.body !== body)
            retry.current = { body, id: crypto.randomUUID() };
        }
        const res = await sendWorkspace(
          { ...payload, requestId: workAction ? retry.current?.id : undefined },
          () =>
            mounted.current &&
            !stale.current &&
            location.hash === "#workspace" &&
            identity.current === current &&
            current !== null,
        );
        if (
          (accountMutation ||
            membershipWrite ||
            pilotWrite ||
            action === "ackPrivacy" ||
            action === "triagePrivacy" ||
            action === "issueStatus" ||
            action === "replySlot" ||
            action === "dismissSlotNotice" ||
            action === "setAvailability" ||
            action === "reserve" ||
            action === "planReviews" ||
            action === "applySop" ||
            action === "declinePair" ||
            action === "cosign" ||
            action === "setDependency" ||
            trialWrite) &&
          res.status >= 500
        )
          throw Error("UNAVAILABLE");
        const result: ResponseData = await res.json();
        if (!mounted.current || location.hash !== "#workspace") return false;
        if (stale.current) {
          // A concurrent tab may have read the revoked cookie while our
          // response was in transit. It must see the final cookie too.
          if (action === "switchWorkspace")
            channel.current?.postMessage("session");
          clear();
          return false;
        }
        if (
          action === "switchWorkspace" &&
          (!result.ok ||
            !result.workspace?.federated ||
            result.workspace.code !== input.workspace ||
            result.workspace.sessionTag === current?.sessionTag)
        )
          throw Error("SWITCH_FAILED");
        if (workAction && res.status < 500) retry.current = null;
        if (
          memberSignOut &&
          result.ok !== true &&
          (result.ok !== false || !result.error)
        )
          throw Error("UNAVAILABLE");
        const sourceOutage = !result.ok && result.error === "FEED_UNAVAILABLE";
        if (
          action === "pullFeeds" &&
          current &&
          (res.status >= 500 || sourceOutage)
        ) {
          // Only an explicit source outage rules out a committed write.
          missingRecord = sourceOutage
            ? "FEED_UNAVAILABLE"
            : "FEED_UNCONFIRMED";
          return false;
        }
        if (!result.ok) {
          if (
            current &&
            (action === "issueRecovery" || action === "revokeRecovery") &&
            (result.error === "STALE_VERSION" || result.error === "CONFLICT")
          ) {
            // Read back the latest revision. Never replay secret changes.
            missingRecord = "RECOVERY_CHANGED";
            return false;
          }
          if (
            action === "saveCosts" &&
            current &&
            (result.error === "STALE_VERSION" || res.status >= 500)
          ) {
            missingRecord =
              result.error === "STALE_VERSION"
                ? "COST_STALE"
                : "COST_UNCONFIRMED";
            return false;
          }
          if (refreshing) {
            clear();
            setError(result.error || "UNAVAILABLE");
            return false;
          }
          if (
            trialWrite &&
            current &&
            (["STALE_VERSION", "CONFLICT", "INVALID_STATE"].includes(
              result.error,
            ) ||
              (["evaluateCase", "saveEvaluationInvoice"].includes(action) &&
                result.error === "NOT_CONFIGURED"))
          ) {
            missingRecord =
              action === "stopTrials" ? "STOP_UNCONFIRMED" : "TRIAL_CHANGED";
            return false;
          }
          if (
            action === "trialState" &&
            comparisonOpen.current &&
            result.error !== "FORBIDDEN" &&
            result.error !== "UNAUTHORIZED"
          ) {
            clear();
            setError(result.error || "UNAVAILABLE");
            return false;
          }
          if (
            current &&
            action === "appeal" &&
            [
              "CONFLICT",
              "STALE_VERSION",
              "INVALID_STATE",
              "APPEAL_SOURCE",
            ].includes(result.error)
          ) {
            missingRecord = result.error;
            return false;
          }
          if (
            current &&
            (action === "pullFeeds" || action === "import") &&
            result.error === "CAPACITY"
          ) {
            missingRecord = "FEED_CAPACITY";
            return false;
          }
          if (current && pilotWrite && result.error === "CAPACITY") {
            missingRecord = "PILOT_CAPACITY";
            return false;
          }
          if (
            current &&
            (result.error === "PILOT_LOCKED" ||
              (pilotWrite && result.error === "INVALID_STATE") ||
              ((pilotWrite || "pilotRevision" in input) &&
                (result.error === "STALE_VERSION" ||
                  result.error === "CONFLICT")))
          ) {
            // A stale selection can also signal lost project access. Drop
            // old private rows before waiting for the replacement snapshot.
            if (action === "wallet" && result.error === "STALE_VERSION")
              clear();
            missingRecord =
              result.error === "PILOT_LOCKED"
                ? result.error
                : pilotWrite
                  ? "PILOT_CHANGED"
                  : result.error;
            return false;
          }
          if (
            (action === "pullFeeds" || action === "import") &&
            current &&
            (result.error === "STALE_VERSION" || result.error === "CONFLICT")
          ) {
            // Keep the owner's release selection, but never replay against a
            // different inbox revision without a fresh confirmation.
            missingRecord =
              result.error === "STALE_VERSION" ? "FEED_STALE" : "FEED_CONFLICT";
            return false;
          }
          if (
            membershipWrite &&
            current &&
            (result.error === "STALE_VERSION" ||
              result.error === "CONFLICT" ||
              result.error === "FORBIDDEN" ||
              (memberSignOut && result.error === "NOT_FOUND"))
          ) {
            clear();
            missingRecord = memberSignOut
              ? "SIGN_OUT_CHANGED"
              : "MEMBER_CHANGED";
            return false;
          }
          if (
            (result.error === "NOT_FOUND" ||
              result.error === "FORBIDDEN" ||
              action === "ackPrivacy" ||
              action === "replySlot" ||
              action === "planReviews" ||
              action === "applySop" ||
              action === "declinePair" ||
              action === "cosign" ||
              action === "setDependency" ||
              result.error === "DEPENDENCY_BLOCKED" ||
              (action === "verify" && result.error === "STALE_VERSION") ||
              (action === "setAvailability" &&
                result.error === "STALE_VERSION") ||
              (action === "reserve" && result.error === "CONFLICT") ||
              action === "setAuthority" ||
              (action === "setAmount" && result.error === "STALE_VERSION")) &&
            current &&
            action !== "state" &&
            action !== "logout"
          ) {
            clear();
            missingRecord = result.error;
            return false;
          }
          if (result.error === "UNAUTHORIZED" || result.error === "FORBIDDEN")
            clear();
          if (
            result.error === "NOT_CONFIGURED" &&
            (checksPassword || action === "login")
          ) {
            setError("TOTP_UNAVAILABLE");
            return false;
          }
          if (totpAction && result.error === "INVALID_STATE") {
            setError("TOTP_SETUP");
            return false;
          }
          if (checksPassword && input.otp && result.error === "INVALID_LOGIN") {
            setError("TOTP_INVALID");
            return false;
          }
          setError(
            action === "logout" && result.error !== "UNAUTHORIZED"
              ? "LOGOUT_FAILED"
              : action === "recover" && result.error === "INVALID_INPUT"
                ? "RECOVERY_PASSWORD"
                : checksPassword && result.error === "INVALID_LOGIN"
                  ? "PASSWORD_INVALID"
                  : checksPassword && result.error === "RATE_LIMITED"
                    ? "PASSWORD_LIMITED"
                    : result.error || "UNAVAILABLE",
          );
          return false;
        }
        const next = result.workspace;
        const signedOutMember = memberSignOut
          ? next?.members.find((m) => m.id === input.id)
          : undefined;
        if (
          memberSignOut &&
          (!res.ok ||
            !current ||
            !signedOutMember ||
            next?.sessionTag !== current.sessionTag ||
            next.actor.id !== current.actorId ||
            !next.memberSessionGuards?.[signedOutMember.id])
        )
          throw Error("UNAVAILABLE");
        trialStopped.current = !!next?.trial?.stopped;
        if (action === "stopTrials" && !trialStopped.current)
          throw Error("STOP_UNCONFIRMED");
        // A sibling tab can lock publishing while a previous download is in flight.
        if (
          (result.wallet || result.credential) &&
          (requestedPolicy !== pilotEpoch.current ||
            next?.pilot?.locked !== false ||
            next.pilot.revision !== input.pilotRevision)
        ) {
          missingRecord = "PILOT_CHANGED";
          return false;
        }
        if (refreshing && firstState.current) {
          firstState.current = false;
          // A provider redirect returns to a new page rather than our login handler.
          if (next?.federated)
            channel.current?.postMessage({ federatedSession: next.sessionTag });
        }
        if (
          action === "beginTotp" &&
          (!next ||
            !result.totpSecret ||
            !/^[A-Z2-7]{32}$/.test(result.totpSecret) ||
            !next.totpPendingUntil)
        )
          throw Error("UNAVAILABLE");
        if (
          action === "issueRecovery" &&
          (!next ||
            !result.recoveryCode ||
            !next.recoveryExpires ||
            !next.recoveryRevision ||
            !/^[a-f0-9]{64}$/.test(next.recoveryRevision) ||
            !/^[a-f0-9]{64}$/.test(result.recoveryCode))
        )
          throw Error("UNAVAILABLE");
        if (current?.sessionTag !== next?.sessionTag || !next) clear();
        identity.current = next
          ? { actorId: next.actor.id, sessionTag: next.sessionTag }
          : null;
        if (
          [
            "logout",
            "switchWorkspace",
            "login",
            "register",
            "join",
            "changePassword",
            "confirmTotp",
            "disableTotp",
            "recover",
          ].includes(action)
        ) {
          logoutIdentity.current = null;
          channel.current?.postMessage("session");
        }
        if (action !== "logout") {
          const stamp = Number(res.headers.get("X-Curnul-Snapshot-At"));
          setClockOffset(
            Number.isSafeInteger(stamp) &&
              stamp > 0 &&
              stamp <= 8640000000000000
              ? stamp - Date.now()
              : 0,
          );
          setSnapshotAt(
            Number.isSafeInteger(stamp) &&
              stamp > 0 &&
              stamp <= 8640000000000000
              ? stamp
              : Date.now(),
          );
          setData(next);
        }
        // Broadcast invalidation only. Each tab reloads its own authorized view.
        const affectsRecords =
          action === "ackPrivacy" ||
          action === "triagePrivacy" ||
          workAction ||
          [
            "issueStatus",
            "acceptNomination",
            "assignReviewer",
            "planReviews",
            "applySop",
            "cosign",
            "declinePair",
            "replySlot",
            "dismissSlotNotice",
            "setAvailability",
            "wallet",
            "setAuthority",
            "setAmount",
            "setDependency",
            "reserve",
            "release",
            "setProjectMember",
            "setProjectRole",
            "createProject",
            "setRole",
            "remove",
            "revokeMemberSessions",
            "link",
            "unlink",
            "sync",
            "import",
            "pullFeeds",
          ].includes(action);
        if (next && affectsRecords) channel.current?.postMessage("records");
        if (trialWrite && next?.trial?.stopped)
          channel.current?.postMessage("trial-stop");
        if (
          action === "issueRecovery" ||
          action === "revokeRecovery" ||
          action === "beginTotp"
        ) {
          channel.current?.postMessage("recovery");
          if (
            current &&
            current.sessionTag === next?.sessionTag &&
            activePanel.current === "account" &&
            issuedAt === recoveryEpoch.current &&
            !document.hidden
          ) {
            if (action === "issueRecovery" && result.recoveryCode)
              setRecoveryCode(result.recoveryCode);
            if (action === "beginTotp" && result.totpSecret)
              setTotpSecret(result.totpSecret);
          }
        }
        if (
          (action === "costs" || action === "saveCosts") &&
          next?.costHistory
        ) {
          setPanel("costs");
          if (action === "saveCosts") channel.current?.postMessage("costs");
        }
        if (action === "reviewReport" && next?.reviewReport)
          setPanel("reviewReport");
        if (action === "profile" && next) setPanel("profile");
        if ((action === "assessment" || action === "trialState") && next)
          setPanel("assessment");
        if (pilotWrite) channel.current?.postMessage("pilot");
        if (result.wallet) {
          const a = document.createElement("a");
          a.download =
            action === "issueStatus"
              ? "Curnul-status.json"
              : result.wallet.format === "curnul-portable-v1"
                ? "Curnul-portable.json"
                : "Curnul-private.json";
          a.href =
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(result.wallet, null, 2));
          a.click();
        }
        setStats(result.stats);
        if (action === "revokeInvites") channel.current?.postMessage("invites");
        if (action === "revokeInvites" || next?.activeInviteCount === 0)
          setInvite("");
        if (result.invite) setInvite(result.invite);
        if (result.ai) setAnswer(result.ai);
        if (result.credential) {
          const link = document.createElement("a");
          link.download = "Curnul-credential.json";
          link.href =
            "data:application/json;charset=utf-8," +
            encodeURIComponent(JSON.stringify(result.credential, null, 2));
          link.click();
        }
        if (signedOutMember) {
          setFeedback({ signedOut: signedOutMember.name });
        } else if (
          action !== "state" &&
          action !== "simulateSop" &&
          !next?.trial?.stopped
        )
          setFeedback(backupLogin ? "backupLogin" : action);
        return true;
      } catch {
        if (!mounted.current || location.hash !== "#workspace") return false;
        if (action === "switchWorkspace") {
          // The old session may already be gone. Read the current cookie once,
          // without ever resending the switch or moving a draft to another scope.
          clear();
          logoutIdentity.current = null;
          uncertain = "SWITCH_FAILED";
          channel.current?.postMessage("session");
          return false;
        }
        if (
          (action === "triagePrivacy" || action === "ackPrivacy") &&
          current
        ) {
          channel.current?.postMessage("records");
          uncertain =
            action === "ackPrivacy" ? "ACK_UNCONFIRMED" : "PRIVACY_UNCONFIRMED";
          return false;
        }
        if (membershipWrite && current) {
          clear();
          channel.current?.postMessage("records");
          missingRecord = memberSignOut
            ? "SIGN_OUT_UNCONFIRMED"
            : "MEMBER_UNCONFIRMED";
          return false;
        }
        if (action === "issueStatus" && current) {
          missingRecord = "PASS_UNCONFIRMED";
          channel.current?.postMessage("records");
          return false;
        }
        if (action === "saveCosts" && current) {
          missingRecord = "COST_UNCONFIRMED";
          return false;
        }
        if (trialWrite && current) {
          if (action === "stopTrials") uncertain = "STOP_UNCONFIRMED";
          else missingRecord = "TRIAL_UNCONFIRMED";
          return false;
        }
        if (pilotWrite && current) {
          channel.current?.postMessage("pilot");
          missingRecord = "PILOT_UNCONFIRMED";
          return false;
        }
        if (action === "pullFeeds" && current) {
          missingRecord = "FEED_UNCONFIRMED";
          return false;
        }
        if (accountMutation) {
          // A lost response cannot distinguish a failed write from a commit.
          // Drop sensitive state everywhere and read back, never replay.
          clear();
          logoutIdentity.current = null;
          uncertain =
            totpAction || backupLogin
              ? "TOTP_UNCONFIRMED"
              : action === "issueRecovery"
                ? "RECOVERY_UNCONFIRMED"
                : action === "changePassword" || action === "recover"
                  ? "PASSWORD_UNCONFIRMED"
                  : "REVOCATION_UNCONFIRMED";
          channel.current?.postMessage("session");
          return false;
        }
        if (
          [
            "planReviews",
            "applySop",
            "cosign",
            "declinePair",
            "replySlot",
            "dismissSlotNotice",
            "reserve",
            "setAuthority",
            "setAmount",
            "setDependency",
            "setAvailability",
          ].includes(action) &&
          current
        ) {
          clear();
          if (
            action === "applySop" ||
            action === "declinePair" ||
            action === "cosign"
          )
            channel.current?.postMessage("records");
          missingRecord = "UNAVAILABLE";
          return false;
        }
        if (
          refreshing ||
          action === "profile" ||
          action === "costs" ||
          action === "reviewReport" ||
          action === "assessment" ||
          action === "trialState"
        )
          clear();
        setError(action === "logout" ? "LOGOUT_FAILED" : "UNAVAILABLE");
        return false;
      } finally {
        lock.current = false;
        setBusy(false);
        setLoading(false);
        if (
          mounted.current &&
          (stale.current ||
            missingRecord ||
            uncertain ||
            refreshPending.current)
        ) {
          stale.current = false;
          refreshPending.current = false;
          void request("state").then((refreshed) => {
            if (trialWrite && refreshed && trialStopped.current) {
              channel.current?.postMessage("trial-stop");
              return;
            }
            if (
              uncertain &&
              mounted.current &&
              (!identity.current ||
                current?.sessionTag === identity.current.sessionTag)
            ) {
              setError(uncertain);
              return;
            }
            if (
              refreshed &&
              missingRecord &&
              mounted.current &&
              current?.sessionTag === identity.current?.sessionTag
            ) {
              if (
                missingRecord === "MEMBER_CHANGED" ||
                missingRecord === "MEMBER_UNCONFIRMED" ||
                memberSignOut
              )
                setPanel("members");
              setError(missingRecord);
            }
          });
        } else if (workspaceRoot.current)
          workspaceRoot.current.style.removeProperty("visibility");
      }
    },
    [hideRecovery],
  );
  useEffect(() => {
    mounted.current = true;
    void request("state");
    const bus =
      typeof BroadcastChannel === "function"
        ? new BroadcastChannel("curnul:session")
        : null;
    channel.current = bus;
    if (bus)
      bus.onmessage = (event) => {
        if (
          identity.current &&
          event.data?.federatedSession === identity.current.sessionTag
        )
          return;
        if (event.data === "invites") {
          setInvite("");
          return;
        }
        if (event.data === "costs") {
          if (identity.current && activePanel.current === "costs") refresh();
          return;
        }
        if (event.data === "records" || event.data === "trial-stop") {
          const affected =
            event.data === "records"
              ? [
                  "items",
                  "intake",
                  "profile",
                  "planner",
                  "members",
                  "projects",
                  "reviewReport",
                  "availability",
                ].includes(activePanel.current)
              : activePanel.current === "assessment";
          if (identity.current && affected) refresh();
          return;
        }
        if (event.data === "pilot") {
          pilotEpoch.current++;
          if (identity.current) refresh();
          return;
        }
        hideRecovery();
        if (event.data === "recovery") {
          if (identity.current && activePanel.current === "account") refresh();
          return;
        }
        setData(null);
        setAnswer("");
        setInvite("");
        setPanel("items");
        identity.current = null;
        retry.current = null;
        if (lock.current) stale.current = true;
        else void request("state");
      };
    const refresh = () => {
      if (lock.current) refreshPending.current = true;
      else void request("state");
    };
    const visible = () => {
      hideRecovery();
      if (!document.hidden && identity.current) refresh();
    };
    // Hide a cached page until the server confirms the session. Keep the
    // mounted form nodes so returning to a valid session preserves drafts.
    const hideCached = (event: PageTransitionEvent) => {
      hideRecovery();
      if (event.persisted && workspaceRoot.current)
        workspaceRoot.current.style.visibility = "hidden";
    };
    const restore = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      hideCached(event);
      refresh();
    };
    document.addEventListener("visibilitychange", visible);
    window.addEventListener("pagehide", hideCached);
    window.addEventListener("pageshow", restore);
    return () => {
      mounted.current = false;
      bus?.close();
      channel.current = null;
      document.removeEventListener("visibilitychange", visible);
      window.removeEventListener("pagehide", hideCached);
      window.removeEventListener("pageshow", restore);
    };
  }, [request, hideRecovery]);
  useEffect(() => {
    if (error) notice.current?.focus();
  }, [error]);
  useEffect(() => {
    if (!feedback) return;
    const timer = window.setTimeout(() => setFeedback(""), 2800);
    return () => window.clearTimeout(timer);
  }, [feedback]);
  const projects = data?.projects ?? [];
  useLimitExpiry(projects);
  const calendarNow = useAvailabilityClock(data?.availability, clockOffset);
  // Drop drafts if their scope disappears instead of falling back to the workspace.
  const scopeKey = JSON.stringify(projects.map((p) => [p.id, p.role]).sort());
  const submit =
    (action: string, extra: Record<string, unknown> = {}) =>
    async (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const form = e.currentTarget;
      if (action === "login") organization.dismiss();
      if (!safeToSend(form)) return;
      const values = Object.fromEntries(new FormData(form));
      if (action === "login") {
        if (!values.otp) delete values.otp;
        if (
          values.recoveryCode &&
          !window.confirm(
            t(
              "Use this recovery code to disable two-step verification and sign out all other sessions?",
              "Dùng mã khôi phục này để tắt xác thực hai bước và đăng xuất tất cả phiên khác?",
            ),
          )
        )
          return;
        const factor = form.querySelector<HTMLInputElement>(
          "[name=otp],[name=recoveryCode]",
        );
        if (factor) factor.value = "";
      }
      if (action === "create") {
        const projectId = projectValue(values.projectId, projects);
        if (projectId === undefined) return;
        values.projectId = projectId;
      }
      if (await request(action, { ...values, ...extra })) form.reset();
    };
  const auth = {
    login: t("Sign in", "Đăng nhập"),
    register: t("Create workspace", "Tạo không gian"),
    join: t("Join by invite", "Nhận lời mời"),
    recover: t("Recover account", "Khôi phục tài khoản"),
  };
  const roles = {
    owner: t("Owner", "Chủ sở hữu"),
    reviewer: t("Reviewer", "Người duyệt"),
    member: t("Member", "Thành viên"),
    viewer: t("Viewer", "Người xem"),
  };
  const work = {
    detect: t("Detected", "Phát hiện"),
    write: t("Wrote", "Viết"),
    test: t("Tested", "Kiểm thử"),
    approve: t("Approved", "Phê duyệt"),
  };
  const states = {
    expired: t("Evidence expired", "Bằng chứng hết hiệu lực"),
    pending: t("In review", "Chờ duyệt"),
    changes: t("Changes requested", "Cần sửa"),
    declined: t("Declined", "Đã từ chối"),
    verified: t("Verified", "Đã xác minh"),
  };
  const labels: Record<WorkAction, string> = {
    pilotLock: t("Pilot lock applied", "Đã khóa theo chế độ thử nghiệm"),
    setDependency: t("Review prerequisites changed", "Đã đổi điều kiện duyệt"),
    setAmount: t("Simulated amount set", "Đã đặt số tiền giả lập"),
    workspaceAccess: t(
      "Workspace permissions reset",
      "Đã thu hồi quyền chia sẻ và xuất",
    ),
    projectAccess: t("Project access updated", "Cập nhật quyền dự án"),
    restore: t("Archived after recovery", "Lưu trữ sau phục hồi"),
    assignReviewer: t(
      "Reviewer assignment updated",
      "Cập nhật phân công duyệt",
    ),
    dependencyRelease: t(
      "Slot released · prerequisite changed",
      "Đã trả ca · điều kiện thay đổi",
    ),
    dependencyReopen: t("Prerequisite changed", "Điều kiện đã thay đổi"),
    expireEvidence: t("Evidence expired", "Bằng chứng hết hiệu lực"),
    create: t("Submit for review", "Gửi xét duyệt"),
    revise: t("Submit revision", "Gửi bản sửa"),
    appeal: t("Appeal submitted", "Đã đề nghị xem lại"),
    verify: t("Verify role", "Xác nhận vai trò"),
    changes: t("Request changes", "Yêu cầu sửa"),
    decline: t("Decline", "Từ chối"),
    grant: t("Allow export", "Cho phép xuất"),
    revoke: t("Revoke export", "Thu hồi quyền xuất"),
    confirm: t("Confirm credit", "Nhận ghi công"),
    withdraw: t("Withdraw consent", "Rút đồng ý"),
    share: t("Share credential", "Chia sẻ chứng nhận"),
    unshare: t("Stop sharing", "Ngừng chia sẻ"),
    export: t("Download credential", "Tải chứng nhận"),
  };
  const sections = {
    items: t("Contributions", "Đóng góp"),
    costs: t("90-day costs", "Chi phí 90 ngày"),
    reviewReport: t("Review outcomes", "Kết quả xét duyệt"),
    availability: t("My availability", "Giờ rảnh"),
    planner: t("Plan reviews", "Lên lịch duyệt"),
    assessment: t("SOP review", "Đánh giá SOP"),
    profile: t("My profile", "Hồ sơ của tôi"),
    account: t("Account", "Tài khoản"),
    intake: t("Import samples", "Nhập dữ liệu mẫu"),
    members: t("Members", "Thành viên"),
    projects: t("Projects", "Dự án"),
    audit: t("Audit log", "Nhật ký"),
    vnpt: t("VNPT test", "Thử VNPT"),
  };
  const owner = data?.actor.role === "owner";
  const pilotLocked = data?.pilot?.locked !== false;
  const credentials = pilotLocked ? [] : (data?.credentials ?? []);
  function sendCredential(action: string, fields: Record<string, unknown>) {
    if (!data || pilotLocked) return;
    void request(action, { ...fields, pilotRevision: data.pilot.revision });
  }
  // A reviewer can outlive a grant in an open, offline tab. Filter the same
  // item set in the list, profile timeline and wallet before rendering.
  const visibleItems =
    data?.items.filter(
      (item) =>
        owner ||
        item.authorId === data.actor.id ||
        covers(
          projects.find((p) => p.id === item.projectId),
          item,
          data.actor.id,
        ),
    ) ?? [];
  const records = visibleItems.filter((item) =>
    canContribute(
      item.projectId
        ? projects.find((p) => p.id === item.projectId)?.role
        : data?.actor.role,
    ),
  );
  const replies =
    data?.slotReplies?.filter((reply) => reply.start > calendarNow) ?? [];
  const dependencies = new Map(data?.dependencies?.map((d) => [d.id, d]));
  const recordMap = new Map(records.map((item) => [item.id, item]));
  const paths =
    owner && dependencies.size
      ? dependencyIndex(dependencies, recordMap)
      : undefined;
  const visibleIds = new Set(visibleItems.map((item) => item.id));
  const roleOptions = (["member", "reviewer", "viewer"] as const).map((r) => (
    <option key={r} value={r}>
      {roles[r]}
    </option>
  ));
  const time = (date: string) =>
    new Date(date).toLocaleString(vi ? "vi-VN" : "en-US");
  const editor = (item?: Item) => (
    <form
      className="ws-stack"
      key={item?.id ?? scopeKey}
      onSubmit={submit(
        item ? "revise" : "create",
        item
          ? {
              id: item.id,
              version: item.version,
              revision: item.history.length,
            }
          : {},
      )}
    >
      {item ? (
        <small>
          {t("Fixed scope", "Phạm vi cố định")} ·{" "}
          <ScopeName vi={vi} projects={projects} projectId={item.projectId} />
        </small>
      ) : (
        <ProjectSelect
          vi={vi}
          projects={projects}
          pilotLocked={pilotLocked}
          label={t("Contribution project", "Dự án đóng góp")}
        />
      )}
      <div className="ws-grid">
        <PrivacyField
          vi={vi}
          label={t("Contribution title", "Tên đóng góp")}
          name="title"
          maxLength={140}
          defaultValue={item?.title}
        />
        <label>
          {t("Contribution role", "Vai trò đóng góp")}
          <select name="role" defaultValue={item?.role ?? "write"}>
            {Object.entries(work).map(([key, label]) => (
              <option value={key} key={key}>
                {label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <PrivacyField
        vi={vi}
        label={t("Source reference", "Tham chiếu nguồn")}
        name="source"
        maxLength={240}
        defaultValue={item?.source}
        placeholder="SOP v2 §4"
      />
      <PrivacyField
        vi={vi}
        label={t("Evidence", "Bằng chứng")}
        name="evidence"
        maxLength={1500}
        defaultValue={item?.evidence}
        multiline
      />
      <button className="btn primary">
        {item ? labels.revise : labels.create}
      </button>
    </form>
  );
  function openRecord(id: string) {
    if (panel !== "items") flushSync(() => setPanel("items"));
    const target = document.getElementById("record-" + id);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
  }
  function record(item: Item) {
    const pending = item.state === "pending";
    const waiting = dependencies.get(item.id)?.blocked;
    const appeal = pending ? item.appeal : undefined;
    const slot = data?.slots?.find(
      (row) => row.item === item.id && row.start + 1800000 > calendarNow,
    );
    const reply = replies.find((r) => r.item === item.id);
    const appointment = data?.assignedSlots?.find(
      (row) => row.item === item.id,
    );
    const project = projects.find((p) => p.id === item.projectId);
    const reviewers =
      data?.members.filter(
        (m) =>
          canContribute(m.role) &&
          m.id !== item.authorId &&
          m.id !== appeal?.priorReviewerId &&
          (!pending || m.id !== item.appealExcluded) &&
          (item.projectId ? memberRole(project, m.id) : m.role) ===
            "reviewer" &&
          covers(project, item, m.id),
      ) ?? [];
    const pair = data?.pairs?.find((p) => p.item === item.id);
    const pairReady = !!(
      pair?.cosigned &&
      pair.booking &&
      appointment &&
      appointment.start + 1800000 > calendarNow
    );
    const assigned = reviewers.find((m) => m.id === item.assignedReviewer);
    const suspended = (id: string) => data?.suspendedReviewerIds?.includes(id);
    const paused = assigned && suspended(assigned.id);
    const candidates = reviewers.filter(
      (m) => m.id !== item.assignedReviewer && !suspended(m.id),
    );
    const declared = data?.availability?.find((r) => r.uid === assigned?.id);
    const firstStart = (Math.floor(calendarNow / 1800000) + 1) * 1800000;
    const starts =
      owner && assigned && !slot && !waiting && pending
        ? (
            (declared?.manual ? undefined : declared?.starts) ??
            Array.from({ length: 96 }, (_, i) => firstStart + i * 1800000)
          ).filter(
            (start) =>
              start >= firstStart &&
              !(reply?.status === "declined" && reply.start === start) &&
              !data?.declinedSlots?.some(
                (s) => s.item === item.id && s.start === start,
              ) &&
              permits(declared, start, calendarNow) &&
              !data?.slots.some(
                (s) =>
                  (s.reviewer === assigned.id || s.secondary === assigned.id) &&
                  s.start === start,
              ) &&
              covers(project, item, assigned.id, start + 1800000),
          )
        : [];
    const mine = item.authorId === data?.actor.id;
    const unsafeAuthor = privacyFindings(item.author).length > 0;
    const authorLeft = !!(
      owner &&
      !mine &&
      (!canContribute(
        data?.members.find((m) => m.id === item.authorId)?.role,
      ) ||
        (item.projectId && !canContribute(memberRole(project, item.authorId))))
    );
    const effectiveRole = item.projectId ? project?.role : data?.actor.role;
    if (!canContribute(effectiveRole)) return null;
    const canRevoke =
      !mine &&
      (owner ||
        (effectiveRole === "reviewer" &&
          item.assignedReviewer === data?.actor.id));
    const reviewer =
      !authorLeft &&
      canRevoke &&
      (!appeal || appeal.priorReviewerId !== data?.actor.id) &&
      (!pending || item.appealExcluded !== data?.actor.id) &&
      (!project?.controlled ||
        (!owner && !!data && covers(project, item, data.actor.id)));
    const verified = item.state === "verified";
    const canAppeal =
      mine &&
      (!item.linked || item.appealSourceCurrent === true) &&
      (item.state === "declined" || item.state === "changes") &&
      !item.history.some(
        (event) => event.action === "appeal" && event.version === item.version,
      );
    const base = {
      id: item.id,
      version: item.version,
      revision: item.history.length,
    };
    const action = (a: WorkAction) => (
      <button
        className="btn"
        onClick={() =>
          a === "share" || a === "grant" || a === "export"
            ? sendCredential(a, base)
            : request(a, base)
        }
      >
        {labels[a]}
      </button>
    );
    return (
      <article
        tabIndex={-1}
        id={"record-" + item.id}
        style={{ scrollMarginTop: "6rem" }}
        className="panel ws-box ws-stack"
        key={item.id + "-" + item.version + "-" + item.state}
      >
        <div className="ws-row">
          <h2>{item.title}</h2>
          <ScopeName vi={vi} projects={projects} projectId={item.projectId} />
          <span className={"badge " + item.state}>{states[item.state]}</span>
          {appeal && (
            <span className="ws-appeal-badge">
              {t("Appeal pending", "Chờ xem xét lại")}
            </span>
          )}
        </div>
        <p>
          {unsafeAuthor ? t("Name hidden", "Đã ẩn tên") : item.author} ·{" "}
          {work[item.role]} · v{item.version} · {time(item.updated)}
        </p>
        {appeal && (
          <p className="ws-appeal">
            <strong>
              {t("Appeal reason", "Lý do đề nghị xem lại")} ·{" "}
              {reasonLabel(appeal.reason, vi)}
            </strong>
            <small>
              {t(
                "A different reviewer must decide this appeal.",
                "Một người khác phải xét lại yêu cầu này.",
              )}
            </small>
          </p>
        )}
        {owner &&
          pending &&
          waiting &&
          !slot &&
          !reply &&
          item.history.at(-1)?.action === "dependencyRelease" && (
            <div className="dep-again">{labels.dependencyRelease}</div>
          )}
        {needsReviewAgain(item) && (
          <div className="dep-again">
            {t(
              "Review again · prerequisite changed",
              "Cần duyệt lại · điều kiện đã thay đổi",
            )}
          </div>
        )}
        {pending && (owner || dependencies.get(item.id)?.blocked) && (
          <ReviewDependencies
            reveal={openRecord}
            item={item}
            owner={owner}
            dependencies={dependencies}
            paths={paths}
            items={recordMap}
            projects={projects}
            booking={slot?.booking}
            busy={busy}
            vi={vi}
            send={request}
          />
        )}
        {reply && pending && (owner || reviewer) && (
          <SlotReply
            vi={vi}
            row={reply}
            owner={owner}
            busy={busy}
            send={request}
          />
        )}
        {!reply &&
          !owner &&
          reviewer &&
          pending &&
          appointment &&
          appointment.start + 1800000 > calendarNow && (
            <p className="ws-hint">
              {t("Your review slot", "Lịch duyệt của bạn")} ·{" "}
              <time dateTime={new Date(appointment.start).toISOString()}>
                {time(new Date(appointment.start).toISOString())}
              </time>{" "}
              · {t("30 minutes, local time", "30 phút, giờ trên thiết bị")}
            </p>
          )}
        {item.linked && (
          <p className="ws-hint">
            {canAppeal
              ? t(
                  "A review keeps the linked content unchanged. Correcting it requires a new nomination.",
                  "Xem lại giữ nguyên nội dung đã liên kết. Muốn sửa nội dung cần đề cử mới.",
                )
              : ["expired", "changes", "declined"].includes(item.state)
                ? t(
                    "This version is closed. Any correction requires a new nomination and acceptance.",
                    "Phiên bản này đã đóng. Nếu sửa, cần đề cử và xác nhận lại.",
                  )
                : t(
                    "Linked to a confirmed pair. A correction requires a new nomination.",
                    "Đã liên kết với cặp nguồn. Nếu sửa, cần đề cử mới.",
                  )}
          </p>
        )}
        {authorLeft && item.state !== "expired" && (
          <p className="ws-hint">
            {!item.projectId
              ? t(
                  "Author no longer has contributor access.",
                  "Tác giả không còn quyền đóng góp.",
                )
              : memberRole(project, item.authorId) === "viewer"
                ? t(
                    "The author has viewer access. Give them a member or reviewer role in this project before assigning or verifying this contribution.",
                    "Tác giả chỉ có quyền xem. Hãy đổi vai trò của họ trong dự án thành thành viên hoặc người duyệt trước khi phân công hoặc xác minh đóng góp.",
                  )
                : t(
                    "Author outside project. Restore their project access before assigning or verifying this contribution.",
                    "Tác giả đã rời dự án. Hãy cấp lại quyền dự án cho tác giả trước khi phân công hoặc xác minh đóng góp.",
                  )}
          </p>
        )}
        {project?.controlled && (
          <ItemAmount
            key={base.revision}
            vi={vi}
            item={item}
            editable={
              owner &&
              pending &&
              !appeal &&
              !authorLeft &&
              !item.assignedReviewer
            }
            send={request}
          />
        )}
        {owner && !authorLeft && item.state !== "expired" && (
          <div className="ws-assignment ws-stack">
            <strong>
              {assigned
                ? t(
                    `Assigned reviewer · ${assigned.name}`,
                    `Người duyệt được chỉ định · ${assigned.name}`,
                  )
                : item.assignedReviewer
                  ? t(
                      "Assignment inactive. Clear or replace it.",
                      "Phân công không còn hiệu lực. Hãy gỡ hoặc thay người duyệt.",
                    )
                  : t("No reviewer assigned", "Chưa phân công người duyệt")}
            </strong>
            {paused && (
              <strong className="ws-danger">
                {t(
                  "Organization sign-in suspended. Release the slot or replace the reviewer.",
                  "Đăng nhập qua tổ chức đã tạm dừng. Hủy giữ lịch hoặc thay người duyệt.",
                )}
              </strong>
            )}
            <small>
              {t(
                "The reviewer can still see this contribution after a decision. Access ends when you replace or remove them, or the author revises the content. These changes also cancel the booking.",
                "Người duyệt vẫn xem được đóng góp sau khi có quyết định. Khi bạn đổi hoặc gỡ người duyệt hay tác giả sửa nội dung, quyền xem kết thúc và lịch đã giữ sẽ bị hủy.",
              )}
            </small>
            <form
              className="ws-row"
              key={JSON.stringify([
                data?.sessionTag,
                item.assignedReviewer,
                base.revision,
                candidates.map((m) => m.id),
              ])}
              onSubmit={submit("assignReviewer", base)}
            >
              {candidates.length > 0 ? (
                <>
                  <label>
                    {t("Assign reviewer", "Chỉ định người duyệt")}
                    <select
                      name="reviewer"
                      aria-label={t("Assign reviewer", "Chỉ định người duyệt")}
                      required
                      defaultValue=""
                    >
                      <option disabled value="">
                        {t("Choose a reviewer", "Chọn người duyệt")}
                      </option>
                      {candidates.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="btn">
                    {t("Save assignment", "Lưu phân công")}
                  </button>
                </>
              ) : (
                !assigned && (
                  <small>
                    {reviewers.some((m) => suspended(m.id))
                      ? t(
                          "Eligible accounts have suspended sign-in. Check Members.",
                          "Tài khoản đủ quyền đang bị tạm dừng đăng nhập. Kiểm tra mục Thành viên.",
                        )
                      : project?.controlled
                        ? !hasAmount(item.amount)
                          ? t(
                              "Save an amount before assigning a reviewer.",
                              "Lưu số tiền trước khi phân công người duyệt.",
                            )
                          : t(
                              "No independent reviewer has a current limit covering this role and amount. Check Projects.",
                              "Không có người duyệt độc lập với hạn mức còn hiệu lực cho vai trò và số tiền này. Hãy kiểm tra mục Dự án.",
                            )
                        : item.projectId
                          ? t(
                              "Add an independent reviewer to this project in Projects.",
                              "Thêm người duyệt độc lập vào dự án ở mục Dự án.",
                            )
                          : t(
                              "Invite an independent reviewer first.",
                              "Hãy mời một người duyệt độc lập trước.",
                            )}
                  </small>
                )
              )}
              {item.assignedReviewer && (
                <button
                  type="button"
                  className="btn"
                  onClick={() =>
                    request("assignReviewer", { ...base, reviewer: "" })
                  }
                >
                  {t("Clear assignment", "Gỡ phân công")}
                </button>
              )}
            </form>
          </div>
        )}
        {owner && pending && pair && (
          <strong>
            {!slot
              ? t(
                  "Two reviewers required · Rebook in Projects → Team schedule",
                  "Cần hai người duyệt · Đặt lại trong Dự án → Lịch toàn nhóm",
                )
              : pair.cosigned
                ? t("Second review confirmed", "Đã có xác nhận thứ hai")
                : t("Awaiting second review", "Chờ xác nhận thứ hai")}
          </strong>
        )}
        {owner &&
          !authorLeft &&
          pending &&
          (!pair || slot) &&
          assigned &&
          ((!waiting && !paused) || slot) && (
            <details key={assigned.id}>
              <summary>
                {t("Book a reviewer", "Giữ lịch người duyệt")}
                {slot ? " · " + time(new Date(slot.start).toISOString()) : ""}
              </summary>
              {slot ? (
                <div className="ws-row">
                  <strong>
                    {assigned.name}
                    {slot.secondary &&
                      " + " +
                        (data?.members.find((m) => m.id === slot.secondary)
                          ?.name ?? "—")}
                  </strong>
                  <button
                    className="btn"
                    onClick={() =>
                      request("release", {
                        ...base,
                        booking: slot.booking,
                        reviewer: slot.reviewer,
                        start: slot.start,
                      })
                    }
                  >
                    {t("Release slot", "Hủy giữ lịch")}
                  </button>
                </div>
              ) : !starts.length ? (
                <p className="ws-hint">
                  {t(
                    "No bookable slot. Check availability, bookings and limits.",
                    "Chưa có ca phù hợp. Kiểm tra giờ rảnh, lịch đã đặt và hạn mức.",
                  )}
                </p>
              ) : (
                <form
                  className="ws-stack"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const fd = new FormData(e.currentTarget);
                    const start = Number(fd.get("start"));
                    if (
                      start <= Date.now() ||
                      !permits(declared, start, Date.now()) ||
                      !covers(project, item, assigned.id, start + 1800000)
                    ) {
                      setError("STALE_VERSION");
                      return;
                    }
                    if (
                      declared?.manual &&
                      !confirmManual(vi, [assigned.name], start)
                    )
                      return;
                    void request("reserve", {
                      ...base,
                      ...(declared?.manual
                        ? { manualRevision: declared.revision }
                        : {}),
                      reviewer: assigned.id,
                      start,
                    });
                  }}
                >
                  <small>
                    {t(
                      "Internal calendar only. Choose a 30-minute slot in your local time. A new revision cancels the booking.",
                      "Lịch nội bộ. Chọn 30 phút theo giờ máy. Gửi phiên bản mới sẽ hủy lịch.",
                    )}
                  </small>
                  <label>
                    {t("Reviewer", "Người duyệt")}
                    <select
                      name="reviewer"
                      aria-label={t("Reviewer", "Người duyệt")}
                      disabled
                    >
                      <option value={assigned.id}>{assigned.name}</option>
                    </select>
                  </label>
                  <label>
                    {t("Start time", "Bắt đầu")}
                    <select
                      key={declared?.revision ?? 0}
                      name="start"
                      required
                      defaultValue=""
                    >
                      <option value="">{t("Choose a time", "Chọn giờ")}</option>
                      {starts.map((start) => (
                        <option key={start} value={start}>
                          {time(new Date(start).toISOString())}
                        </option>
                      ))}
                    </select>
                  </label>
                  <button className="btn primary">
                    {t("Reserve slot", "Giữ lịch")}
                  </button>
                </form>
              )}
            </details>
          )}
        <details>
          <summary>
            {t("Evidence and history", "Bằng chứng và lịch sử")}
          </summary>
          <strong>
            {item.linked
              ? t(
                  "Confirmed ticket and SOP pair",
                  "Cặp phiếu và SOP đã xác nhận",
                )
              : item.source}
          </strong>
          <p className="ws-text">{item.evidence}</p>
          {item.history.map((event, i) => (
            <p className="ws-event" key={i}>
              {time(event.at)} ·{" "}
              {event.action === "dependencyReopen" ||
              event.action === "dependencyRelease"
                ? t("System", "Hệ thống")
                : event.actor}{" "}
              · {labels[event.action]} · v{event.version}{" "}
              {event.action === "appeal"
                ? reasonLabel(event.note, vi)
                : event.note}
            </p>
          ))}
        </details>
        {item.note && (
          <p className="ws-hint">
            {item.reviewer} · {item.note}
          </p>
        )}
        {canAppeal && (
          <AppealForm
            key={"appeal-" + base.revision}
            vi={vi}
            send={(reason) => void request("appeal", { ...base, reason })}
          />
        )}
        {reviewer &&
          (pending || (verified && item.appealExcluded !== data?.actor.id)) && (
            <form
              className="ws-stack"
              onSubmit={(e) => {
                e.preventDefault();
                if (!safeToSend(e.currentTarget)) return;
                const button = (e.nativeEvent as SubmitEvent).submitter;
                if (button instanceof HTMLButtonElement)
                  void request(button.value, {
                    ...base,
                    note: new FormData(e.currentTarget).get("note"),
                  });
              }}
            >
              <PrivacyField
                vi={vi}
                label={t(
                  "Reason for changes or decline",
                  "Lý do yêu cầu sửa hoặc từ chối",
                )}
                name="note"
                maxLength={600}
                preventEnter
              />
              <div className="ws-row">
                {pending && (
                  <button
                    type="button"
                    className="btn primary"
                    disabled={waiting || (!!pair && !pairReady)}
                    onClick={() =>
                      request(
                        "verify",
                        pair ? { ...base, booking: pair.booking } : base,
                      )
                    }
                  >
                    {labels.verify}
                  </button>
                )}
                {pending && pair && (
                  <strong>
                    {pairReady
                      ? t("Second review confirmed", "Đã có xác nhận thứ hai")
                      : t("Second review required", "Cần xác nhận thứ hai")}
                  </strong>
                )}
                <button className="btn" value="changes">
                  {labels.changes}
                </button>
                {pending && (
                  <button
                    className="btn ws-danger"
                    value="decline"
                    formNoValidate
                  >
                    {labels.decline}
                  </button>
                )}
              </div>
            </form>
          )}
        {verified && (
          <>
            <small>
              {item.confirmed
                ? t("Credit accepted", "Đã nhận ghi công")
                : t("Credit unconfirmed", "Chưa nhận ghi công")}{" "}
              {!pilotLocked && (
                <>
                  ·{" "}
                  {item.granted
                    ? t("Export allowed", "Được xuất")
                    : t("Export restricted", "Chưa được xuất")}{" "}
                  ·{" "}
                  {item.shared
                    ? t("Shared", "Đã chia sẻ")
                    : t("Private", "Riêng tư")}
                </>
              )}
            </small>
            <div className="ws-row">
              {!pilotLocked &&
                (item.granted
                  ? canRevoke && action("revoke")
                  : reviewer && action("grant"))}
              {mine && (
                <>
                  {action(item.confirmed ? "withdraw" : "confirm")}
                  <small>
                    {t(
                      "Optional. Anyone with record access can see your choice in its history. Withdrawing stops sharing and new exports. Existing copies remain.",
                      "Bạn có thể bỏ qua. Người có quyền xem phiếu thấy lựa chọn trong lịch sử. Rút đồng ý sẽ dừng chia sẻ và xuất mới. Bản đã tải vẫn còn.",
                    )}
                  </small>
                </>
              )}
              {!pilotLocked && (
                <>
                  {unsafeAuthor && <BlockedCredential vi={vi} />}
                  {mine && !unsafeAuthor && item.confirmed && item.granted && (
                    <small>
                      {item.projectId
                        ? t(
                            "Only viewers in this project will see your name, role and version when you share. You can download without sharing.",
                            "Khi chia sẻ, chỉ người có vai trò xem trong dự án này thấy tên, vai trò và phiên bản. Bạn có thể tải riêng.",
                          )
                        : t(
                            "Sharing lets all workspace viewers see your name, role and version. You can download without sharing.",
                            "Chia sẻ cho mọi người có vai trò xem biết tên, vai trò và phiên bản. Bạn có thể tải riêng.",
                          )}
                    </small>
                  )}
                  {mine && item.shared && action("unshare")}
                  {mine && !unsafeAuthor && item.confirmed && item.granted && (
                    <>
                      {!item.shared && action("share")}
                      {action("export")}
                      {data?.signing && item.shared && (
                        <button
                          className="btn"
                          type="button"
                          onClick={() => {
                            if (
                              window.confirm(
                                t(
                                  "Create a 7-day pass for authorized viewers? It replaces the previous pass. The signed file includes your name, role, version, expiry and a random code. Anyone holding it can read these fields offline.",
                                  "Tạo thẻ 7 ngày cho người có quyền xem? Thẻ mới thay thẻ cũ. Bất kỳ ai giữ tệp đã ký đều có thể đọc tên, vai trò, phiên bản, hạn sử dụng và mã ngẫu nhiên khi ngoại tuyến.",
                                ),
                              )
                            )
                              sendCredential("issueStatus", base);
                          }}
                        >
                          {t("Download 7-day pass", "Tải thẻ 7 ngày")}
                        </button>
                      )}
                    </>
                  )}
                </>
              )}
            </div>
          </>
        )}
        {mine && !item.linked && item.state !== "expired" && (
          <details>
            <summary>{t("Edit and resubmit", "Chỉnh sửa và gửi lại")}</summary>
            {editor(item)}
          </details>
        )}
      </article>
    );
  }
  return (
    <div className="ws" lang={vi ? "vi" : "en"} ref={workspaceRoot}>
      <div className="ws-bar">
        <div className="ws-row ws-wide">
          <div className="ws-logo">
            <img alt="" src="/mark.svg" width={32} />
            Curnul
          </div>
          <button
            className="btn"
            onClick={onDemo}
            disabled={busy || organization.pending}
          >
            <ArrowLeft size={16} />
            {t("Local demo", "Demo cục bộ")}
          </button>
          <button className="btn" onClick={toggleLanguage}>
            <Globe2 size={16} />
            {vi ? "EN" : "VI"}
          </button>
          {data && (
            <button
              className="btn"
              disabled={busy}
              onClick={() => request("logout")}
            >
              <LogOut size={16} />
              {t("Sign out", "Đăng xuất")}
            </button>
          )}
        </div>
      </div>
      <div
        role="main"
        className={"ws-wide ws-body ws-stack " + (!data ? "ws-auth" : "")}
      >
        {organization.failed && (
          <div role="alert" className="ws-error ws-row">
            {t(
              "Organization sign-in failed. Try again or contact the test operator.",
              "Đăng nhập qua tổ chức không thành công. Hãy thử lại hoặc liên hệ người vận hành bản thử.",
            )}
            <button
              type="button"
              className="btn"
              onClick={organization.dismiss}
            >
              {t("Dismiss", "Đóng")}
            </button>
          </div>
        )}
        {error && (
          <div role="alert" className="ws-error" ref={notice} tabIndex={-1}>
            {errors[error] ?? errors.UNAVAILABLE}{" "}
            {!error.startsWith("FEED_") && !error.startsWith("SIGN_OUT_") && (
              <button
                className="btn"
                disabled={busy}
                onClick={() =>
                  request(error === "LOGOUT_FAILED" ? "logout" : "state")
                }
              >
                {t("Retry", "Thử lại")}
              </button>
            )}
          </div>
        )}
        <div role="status" className="ws-status">
          {busy || organization.pending
            ? t("Working…", "Đang xử lý…")
            : feedback === "logout"
              ? t("Signed out", "Đã đăng xuất")
              : feedback === "backupLogin"
                ? t(
                    "Two-step verification disabled. Generate a new recovery code.",
                    "Đã tắt xác thực hai bước. Hãy tạo mã khôi phục mới.",
                  )
                : feedback === "changePassword" || feedback === "recover"
                  ? t(
                      "Password changed. Sign in again.",
                      "Đã đổi mật khẩu. Vui lòng đăng nhập lại.",
                    )
                  : feedback === "applySop"
                    ? t("Team slots reserved", "Đã giữ lịch nhóm")
                    : feedback === "declinePair"
                      ? t(
                          "Slot declined · Both seats released",
                          "Đã từ chối giờ hẹn và hủy lịch của cả hai người",
                        )
                      : feedback === "cosign"
                        ? t(
                            "Second review recorded",
                            "Đã ghi nhận lượt duyệt thứ hai",
                          )
                        : typeof feedback === "object"
                          ? t(
                              `Sign-out request completed for ${feedback.signedOut}.`,
                              `Đã xử lý yêu cầu đăng xuất cho ${feedback.signedOut}.`,
                            )
                          : feedback
                            ? t("Done", "Đã xong")
                            : ""}
        </div>
        {!loading && (
          <fieldset
            disabled={busy || organization.pending}
            className="ws-stack"
            key={data ? data.sessionTag + data.actor.role : "auth"}
          >
            {!data ? (
              <section className="panel ws-box ws-stack">
                <KeyRound color="var(--green)" size={28} />
                <h1>{t("Team workspace", "Không gian nhóm")}</h1>
                <p>
                  {t(
                    "Use fictional names and data only. Choose a unique password.",
                    "Chỉ dùng tên và dữ liệu giả. Đặt mật khẩu riêng cho bản thử.",
                  )}
                </p>
                <div
                  className="ws-row"
                  role="radiogroup"
                  aria-label={t("Account access", "Truy cập tài khoản")}
                >
                  {(Object.keys(auth) as Auth[]).map((key) => (
                    <label key={key} className="ws-choice">
                      <input
                        type="radio"
                        name="access"
                        checked={mode === key}
                        onChange={() => {
                          setMode(key);
                          organization.dismiss();
                          setError("");
                        }}
                      />
                      {auth[key]}
                    </label>
                  ))}
                </div>
                {mode === "login" && organization.available && (
                  <form
                    className="ws-hint ws-stack"
                    method="post"
                    onSubmit={(event) => {
                      event.preventDefault();
                      setError("");
                      void organization.signIn(
                        new FormData(event.currentTarget).get("workspace"),
                      );
                    }}
                  >
                    {organization.requiresWorkspace && (
                      <label>
                        {t(
                          "Organization workspace code",
                          "Mã không gian tổ chức",
                        )}
                        <input
                          name="workspace"
                          required
                          pattern="[0-9a-f]{20}"
                          maxLength={20}
                          autoComplete="off"
                          autoCapitalize="none"
                          spellCheck={false}
                          title={t(
                            "20 characters, 0–9 and a–f",
                            "20 ký tự từ 0–9 và a–f",
                          )}
                        />
                      </label>
                    )}
                    <button type="submit" className="btn">
                      {t("Sign in with organization", "Đăng nhập qua tổ chức")}
                    </button>
                    <small>
                      {t(
                        "Use only a test identity set up by the operator. You will continue on the organization’s sign-in page.",
                        "Chỉ dùng tài khoản thử nghiệm do người vận hành cấp. Bạn sẽ được chuyển đến trang đăng nhập của tổ chức.",
                      )}
                    </small>
                  </form>
                )}
                {mode === "recover" ? (
                  <RecoverForm vi={vi} send={request} busy={busy} />
                ) : (
                  <form
                    method="post"
                    key={mode}
                    onSubmit={submit(mode)}
                    className="ws-stack"
                  >
                    {mode === "register" ? (
                      <PrivacyField
                        vi={vi}
                        label={t("Organization", "Tổ chức")}
                        name="organization"
                        minLength={2}
                        maxLength={50}
                      />
                    ) : mode === "join" ? (
                      <label>
                        {t("Invitation code", "Mã mời")}
                        <input name="invite" autoComplete="off" required />
                      </label>
                    ) : (
                      <label>
                        {t("Workspace code", "Mã không gian")}
                        <input
                          name="code"
                          required
                          pattern="[0-9a-fA-F]{20}"
                          placeholder={t("20 characters", "20 ký tự")}
                        />
                      </label>
                    )}
                    {mode === "login" ? (
                      <label>
                        {t("Display name", "Tên hiển thị")}
                        <input
                          required
                          name="name"
                          autoComplete="username"
                          minLength={2}
                          maxLength={50}
                        />
                      </label>
                    ) : (
                      <PrivacyField
                        vi={vi}
                        label={t("Display name", "Tên hiển thị")}
                        name="name"
                        autoComplete="username"
                        minLength={2}
                        maxLength={50}
                      />
                    )}
                    <label>
                      {t(
                        "Password (12–128 characters)",
                        "Mật khẩu (12–128 ký tự)",
                      )}
                      <input
                        required
                        name="password"
                        type="password"
                        minLength={12}
                        maxLength={128}
                        autoComplete={
                          mode === "login" ? "current-password" : "new-password"
                        }
                      />
                    </label>
                    {mode === "login" && <LoginFactor vi={vi} />}
                    <button className="btn primary">{auth[mode]}</button>
                  </form>
                )}
                <a href="#wallet">
                  {t("Open saved credentials", "Mở chứng nhận đã lưu")}
                </a>
              </section>
            ) : (
              <>
                <div className="ws-row ws-identity">
                  <h1>{data.organization}</h1>
                  <div className="ws-identity-meta">
                    <span>
                      {data.actor.name} · {roles[data.actor.role]}
                    </span>
                    <span>
                      {t("Synthetic data only", "Chỉ dùng dữ liệu giả")}
                    </span>
                  </div>
                  <button className="btn" onClick={() => request("state")}>
                    <RefreshCw size={16} />
                    {t("Refresh", "Tải lại")}
                  </button>
                </div>
                {owner && data.storage && (
                  <StorageUsage vi={vi} usage={data.storage} compact />
                )}
                {pilotLocked && (
                  <p className="ws-hint" role="status" data-pilot="">
                    {t(
                      "Pilot lock active · Credential sharing and downloads are off.",
                      "Đang khóa thử nghiệm · Đã tắt chia sẻ và tải chứng nhận.",
                    )}
                  </p>
                )}
                {pilotLocked &&
                  data.actor.role === "reviewer" &&
                  data.pilotReview?.pendingUntil && (
                    <PilotControls
                      key={data.pilot.revision}
                      vi={vi}
                      pilot={data.pilot}
                      review={data.pilotReview}
                      clockOffset={clockOffset}
                      deciding
                      send={request}
                      busy={busy}
                    />
                  )}
                <div className="workspace-code">
                  {t("Workspace code", "Mã không gian")}{" "}
                  <code>{data.code}</code>
                  {data.federated && data.canSwitchWorkspace && (
                    <details className="ws-switch">
                      <summary>{t("Switch workspace", "Chuyển nhóm")}</summary>
                      <form
                        method="post"
                        className="ws-row"
                        onSubmit={(event) => {
                          event.preventDefault();
                          const workspace = new FormData(
                            event.currentTarget,
                          ).get("workspace");
                          if (workspace === data.code) {
                            setError("SWITCH_FAILED");
                            return;
                          }
                          if (
                            window.confirm(
                              t(
                                "Switch workspace in all tabs? Unsaved edits will be lost.",
                                "Chuyển nhóm ở mọi thẻ? Các thay đổi chưa lưu sẽ bị mất.",
                              ),
                            )
                          )
                            void request("switchWorkspace", { workspace });
                        }}
                      >
                        <label>
                          {t(
                            "Destination workspace code",
                            "Mã nhóm cần chuyển đến",
                          )}
                          <input
                            name="workspace"
                            required
                            pattern="[0-9a-f]{20}"
                            maxLength={20}
                            autoComplete="off"
                            autoCapitalize="none"
                            spellCheck={false}
                            title={t(
                              "20 characters, 0–9 and a–f",
                              "20 ký tự từ 0–9 và a–f",
                            )}
                          />
                        </label>
                        <button className="btn primary" type="submit">
                          {t("Switch", "Chuyển")}
                        </button>
                      </form>
                    </details>
                  )}
                </div>
                <div className="ws-row workspace-tabs">
                  {(Object.keys(sections) as Panel[])
                    .filter(
                      (key) =>
                        (owner && key !== "availability") ||
                        (key === "availability" &&
                          (data.actor.role === "reviewer" ||
                            data.actor.role === "member")) ||
                        key === "account" ||
                        (key === "profile" && data.actor.role !== "viewer") ||
                        key === "items" ||
                        (key === "assessment" &&
                          data.actor.role === "reviewer"),
                    )
                    .map((key) => (
                      <button
                        key={key}
                        className="ws-choice"
                        aria-pressed={panel === key}
                        onClick={() => {
                          hideRecovery();
                          if (
                            key === "profile" ||
                            key === "assessment" ||
                            key === "costs" ||
                            key === "reviewReport"
                          ) {
                            void request(key);
                            return;
                          }
                          setPanel(key);
                          setError("");
                          setFeedback("");
                        }}
                      >
                        {key === "items" && data.actor.role === "viewer"
                          ? t("Credentials", "Chứng nhận")
                          : sections[key]}
                      </button>
                    ))}
                </div>
                {(panel === "items" || panel === "availability") &&
                  data.cosignTasks?.map((task) => (
                    <CosignTasks
                      key={task.booking}
                      task={task}
                      clockOffset={clockOffset}
                      vi={vi}
                      busy={busy}
                      send={request}
                    />
                  ))}
                {(panel === "items" || panel === "availability") &&
                  !!data.slotNotices?.length && (
                    <SlotNotices
                      vi={vi}
                      data={data}
                      busy={busy}
                      send={request}
                      open={openRecord}
                      clockOffset={clockOffset}
                    />
                  )}
                {panel === "availability" &&
                  (data.actor.role === "reviewer" ||
                    data.actor.role === "member") && (
                    <Availability
                      vi={vi}
                      data={data}
                      busy={busy}
                      send={request}
                      now={calendarNow}
                      key={
                        data.sessionTag +
                        "." +
                        (data.availability?.find((r) => r.uid === data.actor.id)
                          ?.revision ?? 0)
                      }
                    />
                  )}
                {panel === "account" && (
                  <Account
                    clockOffset={clockOffset}
                    vi={vi}
                    data={data}
                    busy={busy}
                    send={request}
                    recoveryCode={recoveryCode}
                    totpSecret={totpSecret}
                    hideRecovery={hideRecovery}
                  />
                )}
                {panel === "profile" &&
                  data.activity &&
                  data.actor.role !== "viewer" && (
                    <>
                      <Activity
                        key={data.pilot?.revision}
                        pilotLocked={pilotLocked}
                        vi={vi}
                        events={data.activity.filter((event) =>
                          visibleIds.has(event.itemId),
                        )}
                        items={visibleItems}
                        projects={projects}
                      />
                      {!pilotLocked && (
                        <WalletExport
                          projects={projects}
                          signing={data.signing}
                          vi={vi}
                          items={visibleItems}
                          uid={data.actor.id}
                          send={sendCredential}
                          key={visibleItems
                            .map((i) => i.id + "." + i.history.length)
                            .join(",")}
                        />
                      )}
                    </>
                  )}
                {panel === "assessment" && data.assessment && (
                  <AssessmentPanel
                    key={data.sessionTag}
                    vi={vi}
                    data={data.assessment}
                    trial={data.trial}
                    send={request}
                    busy={busy}
                  />
                )}
                {panel === "items" && (
                  <>
                    {data.actor.role !== "viewer" && (
                      <>
                        {owner && data.dependencies && (
                          <DependencySummary
                            rows={data.dependencies}
                            items={recordMap}
                            vi={vi}
                            reveal={openRecord}
                          />
                        )}
                        {owner && (
                          <PairQueue
                            data={data}
                            vi={vi}
                            clockOffset={clockOffset}
                            open={() => {
                              flushSync(() => setPanel("projects"));
                              const target =
                                document.querySelector<HTMLDetailsElement>(
                                  ".team-sop",
                                );
                              if (target) {
                                target.open = true;
                                target
                                  .querySelector("summary")
                                  ?.focus({ preventScroll: true });
                                target.scrollIntoView({ block: "start" });
                              }
                            }}
                          />
                        )}
                        <ReplySummary
                          rows={replies}
                          records={records}
                          vi={vi}
                          open={openRecord}
                        />
                        <WorkspaceStats
                          vi={vi}
                          items={records}
                          now={snapshotAt}
                        />
                        {data.privacyTasks && (
                          <PrivacyTasks
                            clockOffset={clockOffset}
                            key={"author-checks-" + data.sessionTag}
                            rows={data.privacyTasks}
                            position={
                              new Map(
                                records.map((item, i) => [item.id, i + 1]),
                              )
                            }
                            vi={vi}
                            busy={busy}
                            open={openRecord}
                            send={request}
                          />
                        )}
                        {records.length > 0 && (
                          <PrivacyInventory
                            clockOffset={clockOffset}
                            key={"privacy-" + data.sessionTag}
                            items={records}
                            scan={
                              owner
                                ? () => void request("revisionPrivacy")
                                : undefined
                            }
                            report={owner ? data.revisionPrivacy : undefined}
                            cases={owner ? data.privacyCases : undefined}
                            review={owner ? request : undefined}
                            busy={busy}
                            vi={vi}
                            onOpen={openRecord}
                          />
                        )}
                        {records.length > 0 && (
                          <RecordInsights
                            key={data.sessionTag}
                            vi={vi}
                            items={records}
                            now={snapshotAt}
                            onOpen={openRecord}
                          />
                        )}
                      </>
                    )}
                    {!owner && projects.length > 0 && (
                      <section className="panel ws-box ws-stack">
                        <h2>
                          {t(
                            "Your project roles",
                            "Vai trò của bạn trong dự án",
                          )}
                        </h2>
                        <div className="ws-row">
                          {projects.map((project) => (
                            <span key={project.id} className="ws-project-name">
                              {project.name} · {roles[project.role]}
                              {project.controlled &&
                                (project.authorities ?? [])
                                  .filter((a) => a.uid === data.actor.id)
                                  .map((a) => (
                                    <span key={a.role}>
                                      <br />
                                      <LimitSummary vi={vi} authority={a} />
                                    </span>
                                  ))}
                            </span>
                          ))}
                        </div>
                      </section>
                    )}
                    {data.actor.role !== "viewer" && (
                      <Nominations
                        key={
                          data.sessionTag + scopeKey + data.nominations.length
                        }
                        vi={vi}
                        data={data}
                        send={request}
                        busy={busy}
                      />
                    )}
                    {data.actor.role !== "viewer" && (
                      <details className="panel ws-box">
                        <summary>
                          <Plus size={16} />
                          {t("Add contribution", "Thêm đóng góp")}
                        </summary>
                        {editor()}
                      </details>
                    )}
                    {records.map(record)}
                    {!pilotLocked &&
                      data.signing &&
                      (data.actor.role === "viewer" ||
                        projects.some((p) => p.role === "viewer")) && (
                        <StatusChecker
                          key={data.sessionTag + scopeKey + data.pilot.revision}
                          data={data}
                          vi={vi}
                          refreshSession={() => {
                            if (
                              identity.current?.sessionTag !== data.sessionTag
                            )
                              return;
                            setData(null);
                            setInvite("");
                            setAnswer("");
                            setPanel("items");
                            identity.current = null;
                            retry.current = null;
                            if (lock.current) stale.current = true;
                            else void request("state");
                          }}
                          busy={busy}
                        />
                      )}
                    {credentials.length > 0 && (
                      <h2>
                        {t("Shared credentials", "Chứng nhận được chia sẻ")}
                      </h2>
                    )}
                    {credentials.map((c, i) => (
                      <div className="panel ws-box ws-row" key={i}>
                        <ShieldCheck color="var(--green)" />
                        {c.name} · {work[c.role]} · v{c.version}
                      </div>
                    ))}
                    {!visibleItems.length && !credentials.length && (
                      <p className="ws-box panel">
                        {t(
                          "No visible records yet.",
                          "Chưa có bản ghi hiển thị.",
                        )}
                      </p>
                    )}
                  </>
                )}
                {owner && panel === "intake" && (
                  <Intake
                    key={data.sessionTag}
                    stats={stats}
                    feedSync={data.feedSync}
                    feedComparison={data.feedComparison}
                    vi={vi}
                    busy={busy}
                    inbox={data.inbox}
                    send={request}
                  />
                )}
                {owner && panel === "projects" && (
                  <Projects
                    clockOffset={clockOffset}
                    now={snapshotAt}
                    vi={vi}
                    data={data}
                    busy={busy}
                    send={request}
                  />
                )}
                {owner && panel === "costs" && data.costHistory && (
                  <CostComparison
                    key={data.sessionTag}
                    vi={vi}
                    history={data.costHistory}
                    busy={busy}
                    save={(scenario, revision) =>
                      request("saveCosts", { scenario, revision })
                    }
                  />
                )}
                {owner && panel === "reviewReport" && data.reviewReport && (
                  <>
                    <ReviewOutcomes
                      vi={vi}
                      data={data}
                      report={data.reviewReport}
                      now={snapshotAt}
                      onOpen={openRecord}
                    />
                    {data.recognition && (
                      <Recognition rows={data.recognition} vi={vi} />
                    )}
                  </>
                )}
                {owner && panel === "planner" && (
                  <ReviewPlanner
                    reveal={openRecord}
                    key={JSON.stringify(
                      data.availability
                        ?.filter(
                          (r) => !r.manual && !fresh(r.checkedAt, calendarNow),
                        )
                        .map((r) => r.uid),
                    )}
                    vi={vi}
                    data={data}
                    busy={busy}
                    send={request}
                  />
                )}
                {owner && panel === "members" && (
                  <>
                    {data.storage && (
                      <StorageUsage vi={vi} usage={data.storage} />
                    )}
                    {data.pilot && (
                      <PilotControls
                        vi={vi}
                        key={data.pilot.revision}
                        pilot={data.pilot}
                        review={data.pilotReview}
                        clockOffset={clockOffset}
                        organization={data.pilotOrganization}
                        upgrade={data.pilotUpgrade}
                        candidates={data.pilotCandidates}
                        reviewers={
                          data.members.filter((m) => m.role === "reviewer")
                            .length
                        }
                        send={request}
                        busy={busy}
                      />
                    )}
                    <section className="panel ws-box ws-stack">
                      <h2>
                        <Users size={17} />{" "}
                        {t("Invite a teammate", "Mời thành viên")}
                      </h2>
                      <form onSubmit={submit("invite")} className="ws-row">
                        <label>
                          {t("Access role", "Quyền truy cập")}
                          <select name="role">{roleOptions}</select>
                        </label>
                        <button className="btn primary">
                          {t("Create invitation", "Tạo mã mời")}
                        </button>
                      </form>
                      {invite && (
                        <div className="ws-hint">
                          {t(
                            "Send privately. Single use, valid for 24 hours.",
                            "Gửi riêng. Dùng một lần trong 24 giờ.",
                          )}{" "}
                          <code>{invite}</code>
                        </div>
                      )}
                    </section>
                    {data.reviewImpact && (
                      <TeamReviewActivity vi={vi} impact={data.reviewImpact} />
                    )}
                    {data.members.map((m) => (
                      <MemberAccess
                        key={
                          m.id + "-" + m.role + "-" + data.memberAccess?.[m.id]
                        }
                        member={m}
                        data={data}
                        vi={vi}
                        roles={roles}
                        busy={busy}
                        send={request}
                      />
                    ))}
                  </>
                )}
                {owner && panel === "audit" && (
                  <section className="panel ws-box">
                    <h2>{sections.audit}</h2>
                    <table className="audit-grid">
                      <thead>
                        <tr>
                          <th>{t("Time", "Thời gian")}</th>
                          <th>{t("Actor", "Người thực hiện")}</th>
                          <th>{t("Action", "Thao tác")}</th>
                          <th>{t("Target", "Đối tượng")}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data.audit
                          .map((entry) => ({
                            ...entry,
                            ...(entry.action === "setDependency"
                              ? dependencyAudit(entry.target, vi, recordMap)
                              : auditLabels(entry, vi, data.members)),
                          }))
                          .map((e, i) => (
                            <tr key={i}>
                              <td>
                                <time dateTime={e.at}>{time(e.at)}</time>
                              </td>
                              <td>{e.actor}</td>
                              <td>
                                <span>{e.action}</span>
                              </td>
                              <td>{e.target}</td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </section>
                )}
                {owner && panel === "vnpt" && (
                  <section className="panel ws-box ws-stack">
                    <h2>{sections.vnpt}</h2>
                    <p>
                      {data.vnptReady
                        ? t(
                            "Send the fixed synthetic example to VNPT for a suggestion. A person must review the result.",
                            "Gửi ví dụ giả lập cố định đến VNPT để nhận gợi ý. Cần người kiểm tra kết quả.",
                          )
                        : t(
                            "VNPT is not configured on this server.",
                            "Máy chủ chưa cấu hình VNPT.",
                          )}
                    </p>
                    <button
                      disabled={!data.vnptReady}
                      className="btn primary"
                      onClick={() => request("analyze")}
                    >
                      {t("Run VNPT test", "Chạy thử VNPT")}
                    </button>
                    {answer && <p className="ws-text ws-hint">{answer}</p>}
                  </section>
                )}
              </>
            )}
          </fieldset>
        )}
      </div>
    </div>
  );
}
