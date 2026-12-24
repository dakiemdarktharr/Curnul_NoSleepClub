export type SopTicket = {
  id: string
  demand: 1 | 2
  primary?: string
  windows: { start: number; reviewers: string[] }[]
}
// The server emits one window per distinct start, already filtered for the
// primary. In an N-ticket plan the other N-1 tickets can block at most N-1
// distinct times, so using a later window cannot improve either objective.
// Divide a separate memory allowance fairly across tickets. If it forces an
// earlier cut we cannot certify optimality, even if search later finishes.
export function retainSopWindows(
  windows: SopTicket['windows'],
  n: number,
  allowance = 120000,
) {
  const limit = Math.max(1, Math.floor(allowance / Math.max(1, n)))
  const kept: SopTicket['windows'] = []
  let single = 0,
    pair = 0,
    used = 0
  const truncated = { 1: false, 2: false }
  for (const w of [...windows].sort((a, b) => a.start - b.start)) {
    const isPair = w.reviewers.length >= 2
    const needed = single < n || (isPair && pair < n)
    if (!needed) {
      if (pair >= n) break
      continue
    }
    if (
      used + w.reviewers.length > limit &&
      single > 0 &&
      (!isPair || pair > 0)
    ) {
      if (single < n) truncated[1] = true
      if (isPair && pair < n) truncated[2] = true
      continue
    }
    kept.push(w)
    used += w.reviewers.length
    single++
    if (isPair) pair++
  }
  return { kept, truncated }
}
type Assignment = { id: string; start: number; reviewers: string[] }
const order = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

// The input is the server's policy-filtered snapshot. A resource is one
// reviewer at one half-hour, even when two tickets belong to different projects.
function prepare(ticket: SopTicket) {
  const { primary, demand } = ticket
  const windows = ticket.windows
    .map(({ start, reviewers }) => {
      const people = [...new Set(reviewers)].sort(order)
      return { start, people }
    })
    .filter(
      (w) =>
        w.people.length >= demand && (!primary || w.people.includes(primary)),
    )
    .sort(
      (a, b) =>
        a.start - b.start ||
        order(JSON.stringify(a.people), JSON.stringify(b.people)),
    )
  const choices = windows.reduce((n, w) => {
    const m = w.people.length
    return (
      n +
      (primary
        ? demand === 1
          ? 1
          : m - 1
        : demand === 1
          ? m
          : (m * (m - 1)) / 2)
    )
  }, 0)
  return { id: ticket.id, primary, demand, windows, choices }
}
type Job = ReturnType<typeof prepare>

// Split unrelated resource pools so a hard conflict in one group cannot
// force the search to permute independent assignments in every other group.
function components(jobs: Job[]) {
  const parents = jobs.map((_, i) => i)
  function root(i: number) {
    while (parents[i] !== i) {
      parents[i] = parents[parents[i]]
      i = parents[i]
    }
    return i
  }
  const seen = new Map<string, number>()
  jobs.forEach((job, i) => {
    for (const w of job.windows)
      for (const uid of job.primary && job.demand === 1
        ? [job.primary]
        : w.people) {
        const key = w.start + '/' + uid
        const j = seen.get(key)
        if (j === undefined) seen.set(key, i)
        else parents[root(j)] = root(i)
      }
  })
  const groups = new Map<number, Job[]>()
  jobs.forEach((job, i) => {
    const r = root(i)
    if (!groups.has(r)) groups.set(r, [])
    groups.get(r)!.push(job)
  })
  return [...groups.values()]
}

export function planSop(tickets: SopTicket[], budget = 60000) {
  const jobs = tickets
    .map(prepare)
    .filter((j) => j.choices)
    .sort(
      (a, b) =>
        a.choices - b.choices || a.demand - b.demand || order(a.id, b.id),
    )
  let complete = true
  const assignments: Assignment[] = []
  for (const group of components(jobs)) {
    const busy = new Map<number, Set<string>>()
    let best: Assignment[] = []
    let cost = 0
    // Seed every component even if the bounded exact search runs out of work.
    for (const { id, primary, demand, windows } of group) {
      for (const { start, people } of windows) {
        const taken = busy.get(start) ?? new Set<string>()
        if (primary && taken.has(primary)) continue
        const reviewers = primary ? [primary] : []
        for (const uid of people) {
          if (reviewers.length === demand) break
          if (uid !== primary && !taken.has(uid)) reviewers.push(uid)
        }
        if (reviewers.length !== demand) continue
        busy.set(start, taken)
        for (const uid of reviewers) taken.add(uid)
        best.push({ id, start, reviewers })
        cost += start
        break
      }
    }
    busy.clear()
    const path: Assignment[] = []
    const suffix = Array<number>(group.length + 1).fill(0)
    for (let i = group.length - 1; i >= 0; i--)
      suffix[i] = suffix[i + 1] + group[i].windows[0].start
    const optimal = () => best.length === group.length && cost === suffix[0]
    function search(i: number, sum: number) {
      if (optimal()) return
      if (--budget < 0) {
        complete = false
        return
      }
      const possible = path.length + group.length - i
      if (
        possible < best.length ||
        (possible === best.length && sum + suffix[i] >= cost)
      )
        return
      if (i === group.length) {
        best = path.slice()
        cost = sum
        return
      }
      const { id, demand, primary, windows } = group[i]
      for (const { start, people } of windows) {
        if (budget < 0 || optimal()) return
        if (--budget < 0) {
          complete = false
          return
        }
        const taken = busy.get(start) ?? new Set<string>()
        busy.set(start, taken)
        if (primary && taken.has(primary)) continue
        function visit(reviewers: string[]) {
          for (const uid of reviewers) taken.add(uid)
          path.push({ id, start, reviewers })
          search(i + 1, sum + start)
          path.pop()
          for (const uid of reviewers) taken.delete(uid)
        }
        if (primary && demand === 1) {
          visit([primary])
          continue
        }
        for (let a = 0; a < people.length; a++) {
          if (budget < 0 || optimal()) return
          if (--budget < 0) {
            complete = false
            return
          }
          const first = people[a]
          if (taken.has(first) || first === primary) continue
          if (primary) {
            visit([primary, first])
            continue
          }
          if (demand === 1) {
            visit([first])
            continue
          }
          for (let b = a + 1; b < people.length; b++) {
            if (budget < 0 || optimal()) return
            if (--budget < 0) {
              complete = false
              return
            }
            if (!taken.has(people[b])) visit([first, people[b]])
          }
        }
      }
      if (budget >= 0) search(i + 1, sum)
    }
    if (!optimal()) {
      if (group.length > 256 || budget <= 0) complete = false
      else search(0, 0)
    }
    assignments.push(...best)
  }
  assignments.sort((a, b) => a.start - b.start || order(a.id, b.id))
  return { complete, assignments }
}
