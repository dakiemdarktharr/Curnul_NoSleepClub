import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { PrivacyCase, PrivacyStatus } from '../shared/revisionPrivacy'
import { categories } from './Privacy'
import {
  Deadline,
  useDeadlineQueue,
  AssignmentOptions,
} from './PrivacyDeadlines'
import './privacyCases.css'

type Props = {
  clockOffset: number
  rows: PrivacyCase[]
  position: Map<string, number>
  incomplete: boolean
  vi: boolean
  busy: boolean
  open: (id: string) => void
  send: (action: string, input?: Record<string, unknown>) => Promise<boolean>
}

const states: Record<PrivacyStatus, [string, string]> = {
  assigned: ['Sent to author', 'Đã giao tác giả'],
  acknowledged: ['Checked by author', 'Tác giả đã kiểm tra'],
  closed: ['Closed', 'Đã đóng'],
  open: ['Open', 'Chưa xử lý'],
  investigating: ['Investigating', 'Đang kiểm tra'],
  escalated: ['Needs escalation', 'Cần chuyển xử lý'],
  falseAlarm: ['False alarm', 'Báo nhầm'],
}
function options(row: PrivacyCase): PrivacyStatus[] {
  if (row.status === 'assigned' || row.status === 'closed') return ['open']
  if (row.status === 'acknowledged') return ['open', 'closed']
  const choices: PrivacyStatus[] = [
    'open',
    'investigating',
    'escalated',
    'falseAlarm',
  ]
  if (row.canAssign && row.status !== 'falseAlarm') choices.push('assigned')
  return choices.filter((s) => s !== row.status)
}

export default function PrivacyCaseList({
  rows,
  position,
  incomplete,
  clockOffset,
  vi,
  busy,
  open,
  send,
}: Props) {
  const [limit, setLimit] = useState(8)
  const { queue, controls, now } = useDeadlineQueue(rows, clockOffset, vi)
  const t = (en: string, vn: string) => (vi ? vn : en)
  return (
    <section className="privacy-cases">
      <h3>
        {t('Flagged versions', 'Phiên bản có cảnh báo')} · {rows.length}
      </h3>
      <small>
        {t(
          'Sending to the author creates an in-app request. Closing keeps the saved version and sharing checks.',
          'Tác giả nhận yêu cầu trong ứng dụng. Đóng yêu cầu vẫn giữ bản lưu và kiểm tra chia sẻ.',
        )}
      </small>
      {controls}
      {queue.slice(0, limit).map((row) => {
        const { id, version, revision, currentVersion, status } = row
        const number = position.get(id)
        if (!number) return null
        const label = t('Record', 'Phiếu') + ' ' + number + ' · v' + version
        return (
          <form
            key={id + '-' + version + '-' + revision}
            onSubmit={(e) => {
              e.preventDefault()
              const fields = new FormData(e.currentTarget)
              const choice = fields.get('status')
              const due = fields.get('dueHours')
              if (!incomplete && !busy && !row.changed && choice !== status)
                void send('triagePrivacy', {
                  id,
                  version,
                  currentVersion,
                  revision,
                  token: row.token,
                  status: choice,
                  ...(choice === 'assigned' && due
                    ? { dueHours: Number(due) }
                    : {}),
                })
            }}
          >
            <div className="case-meta">
              <button
                className="btn"
                type="button"
                onClick={() => open(id)}
                aria-label={
                  t('Open current record for ', 'Mở phiếu hiện tại của ') +
                  label
                }
              >
                {label}
                <ArrowUpRight size={14} />
              </button>
              <span data-step={status}>{states[status][+vi]}</span>
            </div>
            <Deadline dueAt={row.dueAt} now={now} vi={vi} />
            <div className="case-kinds">
              {row.kinds.map((kind) => (
                <span key={kind}>{categories[kind][+vi]}</span>
              ))}
            </div>
            {row.changed && (
              <small className="ws-error">
                {t(
                  'Stored content or flags changed. Check the archive before acting.',
                  'Nội dung hoặc cảnh báo đã đổi. Cần kiểm tra kho lưu trước khi xử lý.',
                )}
              </small>
            )}
            <fieldset disabled={incomplete || busy || row.changed}>
              <AssignmentOptions vi={vi} label={label}>
                <option value="" disabled>
                  {t('Change status', 'Đổi trạng thái')}
                </option>
                {options(row).map((s) => (
                  <option key={s} value={s}>
                    {s === 'assigned'
                      ? t('Send to author', 'Giao tác giả')
                      : s === 'closed'
                        ? t('Close after review', 'Đóng sau khi rà soát')
                        : s === 'open'
                          ? t('Reopen', 'Mở lại')
                          : states[s][+vi]}
                  </option>
                ))}
              </AssignmentOptions>
              <button className="btn" type="submit">
                {t('Save status', 'Lưu trạng thái')}
              </button>
            </fieldset>
          </form>
        )
      })}
      {limit < queue.length && (
        <button
          className="btn"
          type="button"
          onClick={() => setLimit((n) => n + 8)}
        >
          {t('Show more', 'Xem thêm')} ({queue.length - limit})
        </button>
      )}
    </section>
  )
}

export function PrivacyTasks({
  clockOffset,
  rows,
  position,
  vi,
  busy,
  open,
  send,
}: Omit<Props, 'incomplete'>) {
  const [limit, setLimit] = useState(6)
  const t = (en: string, vn: string) => (vi ? vn : en)
  const visible = rows.filter((row) => position.has(row.id))
  const { queue, controls, now } = useDeadlineQueue(visible, clockOffset, vi)
  if (!visible.length) return null
  return (
    <section
      className="panel box privacy-cases author-checks"
      aria-label={t('Privacy requests', 'Yêu cầu rà soát')}
    >
      <h3>
        {t('Privacy requests', 'Yêu cầu rà soát')} · {visible.length}
      </h3>
      {controls}
      {queue
        .slice(0, limit)
        .map(
          ({
            id,
            version,
            currentVersion,
            status,
            kinds,
            revision,
            token,
            dueAt,
          }) => {
            const label =
              t('Record ', 'Phiếu ') + position.get(id) + ' · v' + version
            return (
              <form
                key={id + '-' + version + '-' + revision + '-' + currentVersion}
                onSubmit={(e) => {
                  e.preventDefault()
                  if (
                    status === 'assigned' &&
                    !busy &&
                    new FormData(e.currentTarget).has('checked')
                  )
                    void send('ackPrivacy', {
                      id,
                      version,
                      currentVersion,
                      revision,
                      token,
                    })
                }}
              >
                <div className="case-meta">
                  <button
                    type="button"
                    className="btn"
                    aria-label={
                      t('Open current record for ', 'Mở phiếu hiện tại của ') +
                      label
                    }
                    onClick={() => open(id)}
                  >
                    {label}
                    <ArrowUpRight size={14} />
                  </button>
                  <span data-step={status}>
                    {status === 'assigned'
                      ? t('Check requested', 'Cần kiểm tra')
                      : t('Awaiting owner review', 'Chờ chủ nhóm rà soát')}
                  </span>
                </div>
                <Deadline dueAt={dueAt} now={now} vi={vi} />
                <div className="case-kinds">
                  {kinds.map((kind) => (
                    <span key={kind}>{categories[kind][+vi]}</span>
                  ))}
                </div>
                {status === 'assigned' && (
                  <fieldset disabled={busy}>
                    <label>
                      <input name="checked" required type="checkbox" />
                      {t(
                        'I checked this warning',
                        'Tôi đã kiểm tra cảnh báo',
                      )}{' '}
                      (v{version})
                    </label>
                    <button type="submit" className="btn primary">
                      {t('Confirm check', 'Xác nhận đã kiểm tra')}
                    </button>
                  </fieldset>
                )}
              </form>
            )
          },
        )}
      {queue.length > limit && (
        <button className="btn" onClick={() => setLimit((n) => n + 6)}>
          {t('Show more', 'Xem thêm')} ({queue.length - limit})
        </button>
      )}
    </section>
  )
}
