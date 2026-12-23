import Capacity from './Capacity'
import { useState } from 'react'
import {
  assignCurrent,
  blockers,
  currentCandidates,
  tickets,
  type Vote,
  finishCheck,
  concurrentShortfall,
} from './engine'
import {
  ArrowRight,
  Check,
  CircleAlert,
  FileText,
  RotateCcw,
  ShieldCheck,
  Users,
} from 'lucide-react'
import {
  compare,
  events,
  linkEvidence,
  people,
  reconcile,
  review,
  secondEvent,
  simulate,
  suggestLinks,
  type Evidence,
  type Mode,
  type Person,
  type Reason,
  type Step,
} from './engine'
import './labs.css'

type Props = { vi: boolean }
const money = (n: number) => n.toLocaleString('vi-VN')
const translator = (vi: boolean) => (en: string, vn: string) => (vi ? vn : en)

function Change({ vi }: Props) {
  const t = translator(vi)
  const [mode, setMode] = useState<Mode>('threshold')
  const [changed, setChanged] = useState([4])
  const [version, setVersion] = useState<2 | 3>(3)
  const [response, setResponse] = useState<
    'pending' | 'late' | 'stale' | 'current'
  >('pending')
  const report = compare(mode)
  const approvals = review(
    version,
    changed,
    response === 'current' || response === 'stale' ? version : 2,
    2,
    response === 'stale' ? 1 : 2,
  )
  const verdict = (value: boolean | null) =>
    value === null
      ? t('Unknown', 'Chưa rõ')
      : value
        ? t('Required', 'Cần duyệt')
        : t('Not required', 'Không cần')
  const modes: Record<Mode, string> = {
    threshold: t('Threshold change', 'Đổi ngưỡng'),
    typo: t('Spelling only', 'Sửa chính tả'),
    ocr: t('Unclear scan', 'Bản quét mờ'),
    exception: t('Exception in §8', 'Ngoại lệ ở §8'),
  }
  return (
    <>
      <section className="panel labs-card">
        <div className="labs-head">
          <h2>
            <FileText />
            {t('Second approval', 'Phê duyệt lần hai')}
          </h2>
          <select
            aria-label={t('Scenario', 'Tình huống')}
            value={mode}
            onChange={(e) => setMode(e.target.value as Mode)}
          >
            {Object.entries(modes).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div className="labs-cols">
          {[report.before, report.after].map((text) => {
            const [ref, quote] = text.split(' · ')
            const translations = {
              threshold: [
                'A second approver is required at or above VND 50 million.',
                'A second approver is required above VND 50 million.',
              ],
              typo: ['Save the recrod.', 'Save the record.'],
              ocr: [
                'A second approver is required at or above VND 50 million.',
                'A second approver is required [?] VND 50 million.',
              ],
              exception: [
                'A second approver is required at or above VND 50 million.',
                'A second approver is required at or above VND 50 million, except under §8.',
              ],
            }
            return (
              <div className="labs-box" key={ref}>
                <b>SOP {ref}</b>
                <p lang="vi">{quote}</p>
                {!vi && (
                  <small>
                    {translations[mode][text === report.before ? 0 : 1]}
                  </small>
                )}
              </div>
            )
          })}
        </div>
        <div className="labs-table">
          <table>
            <thead>
              <tr>
                <th>{t('Amount', 'Số tiền')} (VND)</th>
                <th>v1</th>
                <th>v2</th>
                <th>{t('Impact', 'Tác động')}</th>
              </tr>
            </thead>
            <tbody>
              {report.cases.map((c) => (
                <tr className={c.changed ? 'labs-selected' : ''} key={c.amount}>
                  <td>{money(c.amount)}</td>
                  <td>{verdict(c.before)}</td>
                  <td>{verdict(c.after)}</td>
                  <td>
                    {report.manual
                      ? t('Check source', 'Kiểm tra nguồn')
                      : c.changed
                        ? t('Changed', 'Thay đổi')
                        : t('Unchanged', 'Giữ nguyên')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div role="status" className={report.manual ? 'labs-alert' : 'labs-ok'}>
          {report.manual ? <CircleAlert /> : <Check />}
          {report.manual
            ? t(
                'Manual review required. Resolve the missing text or reference first.',
                'Cần người kiểm tra lại nội dung thiếu hoặc tham chiếu.',
              )
            : report.cases.some((c) => c.changed)
              ? t(
                  'Only the decision at VND 50 million changes.',
                  'Chỉ giao dịch đúng 50 triệu đồng đổi quyết định.',
                )
              : t(
                  'No change to the approval rule.',
                  'Quy tắc duyệt giữ nguyên.',
                )}
        </div>
      </section>
      <section className="panel labs-card">
        <h2>
          <ShieldCheck />
          {t('Review dependencies', 'Phê duyệt theo điều khoản')}
        </h2>
        <p>
          {t(
            'Independent exercise. Start with v2 approved, then mark the clauses affected by the restoration.',
            'Bài thử độc lập. Bắt đầu từ v2 đã duyệt, chọn điều khoản bị ảnh hưởng khi khôi phục.',
          )}
        </p>
        <div className="labs-row">
          <select
            aria-label={t('Active version', 'Bản hiện hành')}
            value={version}
            onChange={(e) => {
              setVersion(Number(e.target.value) as 2 | 3)
              setResponse('pending')
            }}
          >
            <option value="2">v2 · {t('Original approval', 'Đã duyệt')}</option>
            <option value="3">v3 · {t('Restored', 'Khôi phục')}</option>
          </select>
          {[4, 5].map((n) => (
            <label key={n}>
              <input
                type="checkbox"
                disabled={version === 2}
                checked={version === 3 && changed.includes(n)}
                onChange={() => {
                  setChanged(
                    changed.includes(n)
                      ? changed.filter((i) => i !== n)
                      : [...changed, n],
                  )
                  setResponse('pending')
                }}
              />
              §{n} {t('changed', 'thay đổi')}
            </label>
          ))}
        </div>
        {approvals.map((a) => (
          <div className="labs-line" key={a.clause}>
            <b>
              §{a.clause} · {a.reviewer}
            </b>
            <span
              className={a.status === 'approved' ? 'labs-ok' : 'labs-alert'}
            >
              {a.status === 'approved'
                ? t('Approved', 'Đã duyệt')
                : t('Review reopened', 'Duyệt lại')}
            </span>
          </div>
        ))}
        {version === 3 && changed.length > 0 && (
          <>
            <div className="labs-row">
              <button
                className="btn"
                onClick={() => setResponse('late')}
                disabled={response === 'current'}
              >
                {t('Receive late v2 vote', 'Nhận phiếu v2 trễ')}
              </button>
              <button
                className="btn"
                onClick={() => setResponse('stale')}
                disabled={response === 'current'}
              >
                {t('Try expired authority', 'Thử quyền hết hạn')}
              </button>
              <button
                className="btn primary"
                disabled={response === 'current'}
                onClick={() => setResponse('current')}
              >
                {t('Simulate valid v3 votes', 'Mô phỏng duyệt v3')}
              </button>
              <button className="btn" onClick={() => setResponse('pending')}>
                <RotateCcw />
                {t('Reset', 'Đặt lại')}
              </button>
            </div>
            <div role="status">
              {response === 'late'
                ? t('Filed against v2 only.', 'Chỉ ghi nhận cho v2.')
                : response === 'stale'
                  ? t(
                      'Authority version mismatch. Review stays open.',
                      'Sai phiên bản quyền. Vẫn cần duyệt lại.',
                    )
                  : response === 'current'
                    ? t(
                        'Source and authority versions match.',
                        'Khớp phiên bản nguồn và quyền.',
                      )
                    : null}
            </div>
          </>
        )}
        <small>
          {t(
            'Historical credit remains with Bình for writing §4 in v2. The claim of 20% fewer errors is unverified.',
            'Bình vẫn được ghi nhận viết §4 v2. Chưa xác minh nhận định giảm lỗi 20%.',
          )}
        </small>
      </section>
    </>
  )
}

function Lineage({ vi }: Props) {
  const t = translator(vi)
  const [replays, setReplays] = useState(0)
  const [extra, setExtra] = useState(false)
  const [fixed, setFixed] = useState(false)
  const [linked, setLinked] = useState(false)
  const replayed = Array.from({ length: replays + 1 }, (_, i) =>
    i % 2 ? [...events].reverse() : events,
  ).flat()
  const loose: Evidence = { ...events[0], id: 'T-99', outcome: null }
  const input: Evidence[] = extra
    ? [...replayed, { ...secondEvent, role: fixed ? 'test' : 'write' }]
    : replayed
  const suggestions = suggestLinks([...input, loose])
  const { outcomes } = reconcile(
    linked ? linkEvidence([...input, loose], loose.id, 'OUT-01', 'Duy') : input,
  )
  const roles = {
    detect: t('Detected', 'Phát hiện'),
    write: t('Wrote', 'Viết'),
    test: t('Tested', 'Kiểm thử'),
    approve: t('Approved', 'Phê duyệt'),
  }
  return (
    <>
      <section className="panel labs-card">
        <h2>
          <Users />
          {t('Reconcile activity', 'Đối soát hoạt động')}
        </h2>
        <p>
          {t(
            'Replay the same eight events in reverse order or add a second unit with the same work title.',
            'Phát lại tám sự kiện theo thứ tự đảo ngược hoặc thêm đơn vị khác có công việc cùng tên.',
          )}
        </p>
        <div className="labs-row">
          <button
            className="btn primary"
            onClick={() => setReplays((r) => r + 1)}
          >
            <RotateCcw />
            {t('Replay events', 'Phát lại')}
          </button>
          <button
            className="btn"
            disabled={extra}
            onClick={() => setExtra(true)}
          >
            + OUT-02
          </button>
          <button
            className="btn"
            onClick={() => {
              setReplays(0)
              setExtra(false)
              setFixed(false)
              setLinked(false)
            }}
          >
            {t('Reset', 'Đặt lại')}
          </button>
        </div>
        <div className="labs-flow" role="status">
          <b>
            {input.length + Number(linked)} {t('received', 'lượt nhận')}
          </b>
          <ArrowRight />
          <b>
            {outcomes.reduce((n, o) => n + o.events.length, 0)}{' '}
            {t('unique events', 'sự kiện gốc')}
          </b>
          <ArrowRight />
          <b>
            {outcomes.length}{' '}
            {t(outcomes.length === 1 ? 'outcome' : 'outcomes', 'kết quả')}
          </b>
        </div>
      </section>
      {outcomes.map((o) => (
        <section key={o.id} className="panel labs-card">
          <h2>
            {o.id} · {o.unit}
          </h2>
          <p>{t(o.title, 'Đối soát ngoại lệ')}</p>
          <div className="labs-row">
            {o.roles.map((r) => (
              <span key={r.person + r.role} className="labs-chip">
                <b>{r.person}</b> · {roles[r.role]}
              </span>
            ))}
          </div>
          {o.id === 'OUT-02' && (
            <div className="labs-row">
              {fixed ? (
                <span className="labs-ok">
                  <Check />
                  {t(
                    'Duy corrected Chi’s role to testing.',
                    'Duy đã sửa vai trò của Chi thành kiểm thử.',
                  )}
                </span>
              ) : (
                <>
                  <span>
                    {t(
                      'Chi disputes writing credit. Duy can correct this unit only.',
                      'Chi phản đối vai trò viết. Duy có thể sửa riêng đơn vị này.',
                    )}
                  </span>
                  <button className="btn" onClick={() => setFixed(true)}>
                    {t('Correct role', 'Sửa vai trò')}
                  </button>
                </>
              )}
            </div>
          )}
          <details>
            <summary>
              {t('Source events', 'Sự kiện gốc')} ({o.events.length})
            </summary>
            {o.events.map((e) => (
              <div key={e.id} className="labs-line">
                <b>
                  {e.id} ·{' '}
                  {e.source === 'ticket' ? 'Ticket' : t('Edit', 'Chỉnh sửa')}
                </b>
                <span>
                  {e.person} · {roles[e.role]}
                </span>
                <span>{e.day}</span>
              </div>
            ))}
          </details>
        </section>
      ))}
      <section className="panel labs-card">
        <h2>{t('Missing acceptance ID', 'Thiếu mã nghiệm thu')}</h2>
        <p>
          T-99 ·{' '}
          {t(
            'Same title and unit. Owner approval required to link to',
            'Trùng tên và đơn vị. Cần chủ việc duyệt để liên kết với',
          )}{' '}
          {suggestions[0].outcome}.
        </p>
        <button
          className="btn"
          disabled={linked}
          onClick={() => setLinked(true)}
        >
          {linked
            ? t('Linked by Duy', 'Duy đã liên kết')
            : t('Approve as Duy', 'Duyệt với vai trò Duy')}
        </button>
      </section>
    </>
  )
}

function eligibilityLabels(vi: boolean): Record<Reason, string> {
  const t = translator(vi)
  return {
    eligible: t('Eligible', 'Đủ điều kiện'),
    absent: t('Absent', 'Vắng mặt'),
    expired: t('Delegation expired', 'Hết ủy quyền'),
    limit: t('Below 50M only', 'Chỉ dưới 50 triệu'),
    conflict: t('Originator', 'Người lập'),
    busy: t('Busy', 'Bận'),
    skill: t('Missing skill', 'Thiếu kỹ năng'),
    authority: t('No authority', 'Không có quyền'),
  }
}

function Coverage({ vi }: Props) {
  const t = translator(vi)
  const [absent, setAbsent] = useState<Person[]>(['Bình'])
  const [amount, setAmount] = useState('50000000')
  const [backup, setBackup] = useState(false)
  const [overlap, setOverlap] = useState(false)
  const [assigned, setAssigned] = useState<Partial<Record<Step, string>>>({})
  const valid =
    /^\d+$/.test(amount) &&
    Number.isSafeInteger(Number(amount)) &&
    Number(amount) > 0
  const rows = valid ? simulate(absent, backup, Number(amount)) : []
  const blocked = rows.filter((r) => r.blocked)
  const gap = overlap && valid ? concurrentShortfall(rows) : 0
  const steps = {
    create: t('Create', 'Lập giao dịch'),
    check: t('Check', 'Kiểm tra'),
    approve: t('Approve', 'Phê duyệt'),
  }
  const reasons = eligibilityLabels(vi)
  return (
    <>
      <section className="panel labs-card">
        <h2>
          <Users />
          {t('Availability on 23 Dec 2026', 'Lịch ngày 23/12/2026')}
        </h2>
        <p>
          {t(
            'Mark people absent. An creates the transaction and cannot check or approve it.',
            'Chọn người vắng mặt. An lập giao dịch nên không thể kiểm tra hoặc duyệt.',
          )}
        </p>
        <div className="labs-row">
          {people
            .filter((p) => backup || p !== 'Hà')
            .map((p) => (
              <label className="labs-chip" key={p}>
                <input
                  type="checkbox"
                  checked={absent.includes(p)}
                  onChange={() => {
                    setAbsent(
                      absent.includes(p)
                        ? absent.filter((n) => n !== p)
                        : [...absent, p],
                    )
                    setAssigned({})
                  }}
                />
                {p}
              </label>
            ))}
        </div>
        <div className="labs-row">
          <label>
            {t('Amount', 'Số tiền')} (VND)
            <input
              type="text"
              inputMode="numeric"
              value={amount}
              aria-invalid={!valid}
              onChange={(e) => {
                setAmount(e.target.value)
                setAssigned({})
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={backup}
              onChange={() => {
                setBackup(!backup)
                setAssigned({})
                setAbsent(absent.filter((p) => p !== 'Hà'))
              }}
            />
            {t('Add Hà as backup', 'Thêm Hà dự phòng')}
          </label>
          <label>
            <input
              type="checkbox"
              checked={overlap}
              onChange={() => {
                setOverlap(!overlap)
                setAssigned({})
              }}
            />
            {t(
              'Check and approve at the same time',
              'Kiểm tra và duyệt cùng giờ',
            )}
          </label>
        </div>
        <div
          role="status"
          className={blocked.length || gap || !valid ? 'labs-alert' : 'labs-ok'}
        >
          {!valid ? (
            t(
              'Enter a positive whole VND amount.',
              'Nhập số tiền nguyên dương.',
            )
          ) : blocked.length ? (
            <>
              <CircleAlert />
              {t(
                'No eligible person for',
                'Không có người đủ điều kiện cho bước',
              )}{' '}
              {blocked.map((r) => steps[r.step]).join(', ')} ·{' '}
              {money(Number(amount))} VND
            </>
          ) : gap ? (
            <>
              <CircleAlert />
              {t(
                'Short by one person. Only Duy can cover either step at this time.',
                'Thiếu một người. Chỉ Duy đủ điều kiện cho hai bước cùng giờ.',
              )}
            </>
          ) : (
            <>
              <Check />
              {t('All steps covered', 'Đủ người cho mọi bước')} ·{' '}
              {money(Number(amount))} VND
            </>
          )}
        </div>
      </section>
      {valid && (
        <section className="panel labs-card">
          <h2>
            <ShieldCheck />
            {t('Control coverage', 'Nhân sự kiểm soát')}
          </h2>
          <p>
            {overlap
              ? t(
                  'One person can cover only one simultaneous control. Try 49,999,999 VND while Bình is away.',
                  'Một người chỉ đảm nhiệm một bước cùng giờ. Thử 49.999.999 đồng khi Bình nghỉ.',
                )
              : t(
                  'Checking and approval occur at different times.',
                  'Kiểm tra và duyệt ở hai khung giờ khác nhau.',
                )}
          </p>
          <div className="labs-table">
            <table>
              <thead>
                <tr>
                  <th>{t('Person', 'Nhân sự')}</th>
                  {rows.map((r) => (
                    <th key={r.step}>{steps[r.step]}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows[0].candidates.map(({ person }, i) => (
                  <tr key={person}>
                    <td>
                      <b>{person}</b>
                    </td>
                    {rows.map((r) => (
                      <td
                        className={
                          r.eligible.includes(person) ? 'labs-selected' : ''
                        }
                        key={r.step}
                      >
                        {reasons[r.candidates[i].reason]}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3>{t('Draft assignments', 'Phân công thử')}</h3>
          {rows.map((r) => (
            <div className="labs-line" key={r.step}>
              <b>{steps[r.step]}</b>
              {r.blocked ? (
                <span className="labs-alert">{t('Blocked', 'Bị chặn')}</span>
              ) : (
                <select
                  value={assigned[r.step] ?? ''}
                  aria-label={steps[r.step]}
                  onChange={(e) =>
                    setAssigned({ ...assigned, [r.step]: e.target.value })
                  }
                >
                  <option value="">{t('Unassigned', 'Chưa giao')}</option>
                  {r.eligible.map((p) => (
                    <option
                      disabled={
                        overlap &&
                        Object.entries(assigned).some(
                          ([step, name]) => step !== r.step && name === p,
                        )
                      }
                      key={p}
                    >
                      {p}
                    </option>
                  ))}
                </select>
              )}
            </div>
          ))}
          <small>
            {t(
              'Selections are local. Changing the scenario clears the draft.',
              'Lựa chọn chỉ lưu tại đây. Đổi tình huống sẽ xóa bản nháp.',
            )}
          </small>
        </section>
      )}
    </>
  )
}

function Blockers({ vi }: Props) {
  const t = translator(vi)
  const [queue, setQueue] = useState(tickets)
  const [selected, setSelected] = useState('OPS-43')
  const [votes, setVotes] = useState<Vote[]>([])
  const [amount, setAmount] = useState(50_000_000)
  const titles: Record<string, string> = {
    'OPS-43': t('Release settlement batch', 'Phát hành lô quyết toán'),
    'OPS-42': t('Check release criteria', 'Kiểm tra điều kiện phát hành'),
    'OPS-41': t('Signed exception approval', 'Chứng từ duyệt ngoại lệ'),
    'OPS-47': t('Balance check', 'Kiểm tra số dư'),
    'OPS-44': t('Review high-value transfer', 'Duyệt chuyển khoản lớn'),
    'OPS-45': t('Close ledger', 'Chốt sổ'),
    'OPS-46': t('Archive ledger', 'Lưu trữ sổ'),
  }
  const diagnosis = blockers(queue, selected, votes)
  const blocked = queue.filter(
    (q) => !['ready', 'done'].includes(blockers(queue, q.id, votes).reason),
  )
  const clear = ['ready', 'done'].includes(diagnosis.reason)
  const owner = queue.find((q) => q.id === 'OPS-44')?.owner
  const labels = {
    done: t('Completed', 'Đã hoàn tất'),
    wait: t('Waiting for OPS-42 to finish', 'Chờ hoàn thành OPS-42'),
    ready: t('Ready to work', 'Có thể bắt đầu'),
    approval: t(
      'Awaiting approval for SOP v3 under authority revision 2',
      'Chờ duyệt SOP v3 theo quyền phiên bản 2',
    ),
    cycle: t(
      'Circular dependency. Ask the operations lead to remove the loop.',
      'Phụ thuộc vòng. Chuyển trưởng nhóm vận hành xử lý vòng lặp.',
    ),
    owner: t(
      'No owner. A manager must assign an eligible reviewer below.',
      'Chưa có người phụ trách. Quản lý cần giao cho người đủ điều kiện bên dưới.',
    ),
    missing: t(
      'Dependency not found. Ask operations to restore the ticket.',
      'Thiếu phiếu phụ thuộc. Chuyển vận hành khôi phục phiếu.',
    ),
  }
  const reasons = eligibilityLabels(vi)
  function record(source: number, authority: number) {
    setVotes((history) => [
      ...history,
      { ticket: 'OPS-41', person: 'Bình', source, authority },
    ])
  }
  return (
    <>
      <section className="panel labs-card">
        <div className="labs-head">
          <h2>
            <FileText />
            {t('Ticket dependencies', 'Phụ thuộc giữa các phiếu')}
          </h2>
          <button
            className="btn"
            onClick={() => {
              setQueue(tickets)
              setAmount(50_000_000)
              setSelected('OPS-43')
              setVotes([])
            }}
          >
            <RotateCcw />
            {t('Reset', 'Đặt lại')}
          </button>
        </div>
        <small>
          {blocked.length}/{queue.length} {t('blocked', 'bị chặn')} ·{' '}
          {blocked.map((q) => q.id).join(', ')}
        </small>
        <label>
          {t('Ticket', 'Phiếu')}
          <select
            value={selected}
            onChange={(e) => setSelected(e.target.value)}
          >
            {queue.map((q) => (
              <option key={q.id} value={q.id}>
                {q.id} · {titles[q.id]}
              </option>
            ))}
          </select>
        </label>
        <div className="labs-flow">
          {diagnosis.path.map((id, i) => (
            <div key={i}>
              <b>{id}</b>
              <br />
              {titles[id]}
              {i < diagnosis.path.length - 1 && (
                <p>
                  {t('Requires', 'Cần')} ↓ {diagnosis.path[i + 1]}
                </p>
              )}
            </div>
          ))}
        </div>
        {selected === 'OPS-43' && (
          <small>
            {t(
              'OPS-43 requires OPS-42 and OPS-47. OPS-47 is complete. The oldest overdue ticket, OPS-44, is unrelated.',
              'OPS-43 cần OPS-42 và OPS-47. OPS-47 đã xong. Phiếu trễ lâu nhất OPS-44 nằm ngoài chuỗi.',
            )}
          </small>
        )}
        <div role="status" className={clear ? 'labs-ok' : 'labs-alert'}>
          {clear ? <Check /> : <CircleAlert />}
          {labels[diagnosis.reason]}
          {diagnosis.handoff &&
            ' · ' +
              t('Next owner', 'Người tiếp nhận') +
              ' ' +
              diagnosis.handoff}
        </div>
        {(diagnosis.reason === 'wait' ||
          (selected === 'OPS-42' && diagnosis.reason === 'ready')) && (
          <div>
            <button
              className="btn primary"
              onClick={() => setQueue(finishCheck(queue, votes))}
            >
              {t('Complete OPS-42', 'Hoàn thành OPS-42')}
            </button>
          </div>
        )}
        {diagnosis.reason === 'approval' && (
          <div className="labs-row">
            <button className="btn" onClick={() => record(2, 2)}>
              {t('Receive late v2 vote', 'Nhận phiếu v2 trễ')}
            </button>
            <button className="btn" onClick={() => record(3, 1)}>
              {t('Try old authority', 'Thử quyền cũ')}
            </button>
            <button className="btn primary" onClick={() => record(3, 2)}>
              {t('Approve v3 as Bình', 'Duyệt v3 với vai trò Bình')}
            </button>
          </div>
        )}
        {votes.length > 0 && (
          <div aria-live="polite">
            {votes.map((v, i) => (
              <div key={i} className="labs-line">
                <span>
                  {v.ticket} · {v.person} · v{v.source} ·{' '}
                  {t('Authority', 'Quyền')} {v.authority}
                </span>
                <b>
                  {blockers(queue, v.ticket, [v]).reason === 'done'
                    ? t('Accepted', 'Đã chấp nhận')
                    : t('History only', 'Chỉ lưu lịch sử')}
                </b>
              </div>
            ))}
          </div>
        )}
      </section>
      <section className="panel labs-card">
        <h2>
          <Users />
          {t('Assign OPS-44', 'Phân công OPS-44')}
        </h2>
        <p>
          {t(
            'An created the transfer. Four reviewers are available on 23 Dec 2026. Hà can approve up to and including VND 50 million.',
            'An lập giao dịch. Bốn người rảnh ngày 23/12/2026. Hà được duyệt đến hết 50 triệu đồng.',
          )}
        </p>
        <label>
          {t('Transfer amount', 'Số tiền chuyển')} (VND)
          <select
            value={amount}
            onChange={(e) => {
              setAmount(Number(e.target.value))
              setQueue(
                queue.map((q) =>
                  q.id === 'OPS-44' ? { ...q, owner: null } : q,
                ),
              )
            }}
          >
            {[49_999_999, 50_000_000, 50_000_001].map((n) => (
              <option key={n} value={n}>
                {money(n)}
              </option>
            ))}
          </select>
        </label>
        <div role="status" className={owner ? 'labs-ok' : 'labs-alert'}>
          {owner
            ? t('Assigned to ', 'Đã giao cho ') + owner
            : t('Unassigned', 'Chưa giao')}
        </div>
        {!currentCandidates(amount).some((c) => c.reason === 'eligible') && (
          <p>{t('No eligible reviewer', 'Không có người đủ điều kiện')}</p>
        )}
        {currentCandidates(amount).map((c) => (
          <div className="labs-line" key={c.person}>
            <b>{c.person}</b>
            <span>
              {c.person === 'Hà' && c.reason === 'limit'
                ? t('Above 50M cap', 'Vượt mức 50 triệu')
                : reasons[c.reason]}
            </span>
            {c.reason === 'eligible' && (
              <button
                className="btn"
                disabled={owner === c.person}
                onClick={() => {
                  setQueue(assignCurrent(queue, c.person, amount))
                  setSelected('OPS-44')
                }}
              >
                {t('Assign to ', 'Giao cho ')}
                {c.person}
              </button>
            )}
          </div>
        ))}
      </section>
    </>
  )
}

export default function Labs({
  tab,
  vi,
}: Props & { tab: 'change' | 'lineage' | 'coverage' | 'blockers' }) {
  return (
    <div className="labs">
      <small>
        {vi
          ? 'Mô phỏng cục bộ · Dữ liệu giả lập'
          : 'Local simulation · Synthetic data'}
      </small>
      {tab === 'change' ? (
        <Change vi={vi} />
      ) : tab === 'lineage' ? (
        <Lineage vi={vi} />
      ) : tab === 'blockers' ? (
        <Blockers vi={vi} />
      ) : (
        <>
          <Coverage vi={vi} />
          <Capacity vi={vi} />
        </>
      )}
    </div>
  )
}
