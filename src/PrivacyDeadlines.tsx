import { useEffect, useState } from 'react'
import type { PrivacyCase } from '../shared/revisionPrivacy'

export function useDeadlineQueue(
  rows: PrivacyCase[],
  offset: number,
  vi: boolean,
) {
  const [lateOnly, setLateOnly] = useState(false)
  const [, tick] = useState(0)
  const now = Date.now() + offset
  const ordered = [...rows].sort(
    (a, b) => (a.dueAt ?? Infinity) - (b.dueAt ?? Infinity),
  )
  const late = ordered.filter((r) => r.dueAt !== undefined && r.dueAt <= now)
  const next = ordered[late.length]?.dueAt
  useEffect(() => {
    if (next === undefined) return
    const timer = window.setTimeout(
      () => tick((n) => n + 1),
      Math.min(2147483647, Math.max(0, next - Date.now() - offset + 1)),
    )
    return () => window.clearTimeout(timer)
  }, [next, offset])
  useEffect(() => {
    if (!late.length) setLateOnly(false)
  }, [late.length])
  const filtered = lateOnly && late.length > 0
  const controls = ordered[0]?.dueAt !== undefined && (
    <div className="deadline-summary">
      <button
        type="button"
        aria-pressed={!filtered}
        onClick={() => setLateOnly(false)}
      >
        {vi ? 'Tất cả' : 'All'} <b>{rows.length}</b>
      </button>
      <button
        type="button"
        disabled={!late.length}
        aria-pressed={filtered}
        onClick={() => setLateOnly(true)}
      >
        {vi ? 'Quá hạn' : 'Overdue'} <b>{late.length}</b>
      </button>
    </div>
  )
  return { now, controls, queue: filtered ? late : ordered }
}

export function Deadline({
  dueAt,
  now,
  vi,
}: {
  dueAt?: number
  now: number
  vi: boolean
}) {
  if (dueAt === undefined) return null
  const date = new Date(dueAt)
  const late = dueAt <= now
  return (
    <time
      className="case-deadline"
      data-late={late}
      dateTime={date.toISOString()}
    >
      {late ? (vi ? 'Quá hạn' : 'Overdue') : vi ? 'Hạn kiểm tra' : 'Due'} ·{' '}
      {date.toLocaleString(vi ? 'vi-VN' : 'en-GB', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      })}{' '}
      (UTC+7)
    </time>
  )
}

export function AssignmentOptions({
  vi,
  label,
  children,
}: {
  vi: boolean
  label: string
  children: React.ReactNode
}) {
  const [assigning, setAssigning] = useState(false)
  return (
    <>
      <select
        name="status"
        required
        defaultValue=""
        aria-label={(vi ? 'Trạng thái mới cho ' : 'New status for ') + label}
        onChange={(e) => setAssigning(e.target.value === 'assigned')}
      >
        {children}
      </select>
      {assigning && (
        <label className="case-window">
          {vi ? 'Hạn kiểm tra' : 'Time to check'}
          <select name="dueHours" defaultValue="">
            <option value="">{vi ? 'Không đặt hạn' : 'No deadline'}</option>
            {[24, 48, 72].map((h) => (
              <option key={h} value={h}>
                {h} {vi ? 'giờ' : 'hours'}
              </option>
            ))}
          </select>
        </label>
      )}
    </>
  )
}
