import { useState } from 'react'
import { ArrowUpRight } from 'lucide-react'
import type { PrivacyCase, PrivacyStatus } from '../shared/revisionPrivacy'
import { categories } from './Privacy'
import './privacyCases.css'

type Props = {
  rows: PrivacyCase[]
  position: Map<string, number>
  incomplete: boolean
  vi: boolean
  busy: boolean
  open: (id: string) => void
  send: (action: string, input?: Record<string, unknown>) => Promise<boolean>
}

const states: Record<PrivacyStatus, [string, string]> = {
  open: ['Open', 'Chưa xử lý'],
  investigating: ['Investigating', 'Đang kiểm tra'],
  escalated: ['Needs escalation', 'Cần chuyển xử lý'],
  falseAlarm: ['False alarm', 'Báo nhầm'],
}
const options = Object.keys(states) as PrivacyStatus[]

export default function PrivacyCaseList({
  rows,
  position,
  incomplete,
  vi,
  busy,
  open,
  send,
}: Props) {
  const [limit, setLimit] = useState(8)
  const t = (en: string, vn: string) => (vi ? vn : en)
  return (
    <section className="privacy-cases">
      <h3>
        {t('Flagged versions', 'Phiên bản có cảnh báo')} · {rows.length}
      </h3>
      <small>
        {t(
          'Tracking only. Saving a status keeps warnings and sharing checks active. No notification is sent.',
          'Trạng thái chỉ để theo dõi. Cảnh báo và kiểm tra chia sẻ vẫn có hiệu lực. Không gửi thông báo.',
        )}
      </small>
      {rows.slice(0, limit).map((row) => {
        const { id, version, revision, currentVersion, status } = row
        const number = position.get(id)
        if (!number) return null
        const label = t('Record', 'Phiếu') + ' ' + number + ' · v' + version
        return (
          <form
            key={id + '-' + version + '-' + revision}
            onSubmit={(e) => {
              e.preventDefault()
              const choice = new FormData(e.currentTarget).get('status')
              if (!incomplete && !busy && !row.changed && choice !== status)
                void send('triagePrivacy', {
                  id,
                  version,
                  currentVersion,
                  revision,
                  token: row.token,
                  status: choice,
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
              <select
                name="status"
                required
                defaultValue=""
                aria-label={t('New status for ', 'Trạng thái mới cho ') + label}
              >
                <option value="" disabled>
                  {t('Change status', 'Đổi trạng thái')}
                </option>
                {options
                  .filter((s) => s !== status)
                  .map((s) => (
                    <option key={s} value={s}>
                      {states[s][+vi]}
                    </option>
                  ))}
              </select>
              <button className="btn" type="submit">
                {t('Save status', 'Lưu trạng thái')}
              </button>
            </fieldset>
          </form>
        )
      })}
      {limit < rows.length && (
        <button
          className="btn"
          type="button"
          onClick={() => setLimit((n) => n + 8)}
        >
          {t('Show more', 'Xem thêm')} ({rows.length - limit})
        </button>
      )}
    </section>
  )
}
