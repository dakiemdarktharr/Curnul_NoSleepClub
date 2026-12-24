import { expect, it } from 'vitest'
import type { Dependency } from '../shared/session'
import type { Item } from '../shared/work'
import { dependencyPath } from '../src/dependencyPath'

function item(id: string, state: Item['state'] = 'pending'): Item {
  return {
    id,
    state,
    title: id,
    authorId: 'author',
    author: 'Demo',
    role: 'write',
    source: 'Sample',
    evidence: 'Sample',
    version: 1,
    reviewer: '',
    note: '',
    confirmed: false,
    granted: false,
    shared: false,
    updated: '',
    history: [],
  }
}

function graph(ids: string[], edges: Record<string, string[]>) {
  const items = new Map(ids.map((id) => [id, item(id)]))
  const rows = new Map<string, Dependency>()
  for (const [id, requires] of Object.entries(edges))
    rows.set(id, { id, requires, blocked: true })
  return { items, rows, path: () => dependencyPath(ids[0], rows, items) }
}

it('E · traces A through B to D, ignoring verified C and unrelated E', () => {
  const { items, rows, path } = graph(['A', 'B', 'C', 'D', 'E'], {
    A: ['C', 'B'],
    B: ['D'],
  })
  items.set('C', item('C', 'verified'))
  expect(path()).toEqual(['A', 'B', 'D'])
  items.set('E', item('E', 'changes'))
  expect(path()).toEqual(['A', 'B', 'D'])
  items.set('D', item('D', 'verified'))
  rows.get('B')!.blocked = false
  expect(path()).toEqual(['A', 'B'])
  items.set('B', item('B', 'verified'))
  rows.get('A')!.blocked = false
  expect(path()).toBeUndefined()
})

it('takes the shortest pending path with stable ties regardless of input order', () => {
  const { rows, path } = graph(['A', 'B', 'C', 'D', 'E', 'F'], {
    A: ['D', 'C', 'B'],
    B: ['E'],
    E: ['F'],
  })
  expect(path()).toEqual(['A', 'C'])
  expect(rows.get('A')!.requires).toEqual(['D', 'C', 'B'])
  rows.get('A')!.requires!.reverse()
  expect(path()).toEqual(['A', 'C'])
})

it('never treats hidden, missing or unavailable prerequisites as reviewable leaves', () => {
  const { rows, items, path } = graph(['A', 'B'], { A: ['B'], B: ['D'] })
  expect(path()).toBeUndefined()
  rows.set('B', { id: 'B', blocked: true, missing: 1 })
  expect(path()).toBeUndefined()
  rows.set('B', { id: 'B', blocked: true })
  expect(path()).toBeUndefined()
  rows.delete('B')
  for (const state of ['changes', 'declined', 'expired', 'verified'] as const) {
    items.set('B', item('B', state))
    expect(path()).toBeUndefined()
  }
  items.set('B', item('B'))
  items.delete('A')
  expect(path()).toBeUndefined()
})

it('terminates on shared cycles even when the server omits the cycle witness', () => {
  const { path } = graph(['A', 'B', 'C', 'D'], {
    A: ['B', 'C'],
    B: ['D'],
    C: ['D'],
    D: ['A'],
  })
  expect(path()).toBeUndefined()
})

it('traces a deep chain without recursion', () => {
  const ids = Array.from({ length: 12000 }, (_, i) => String(i))
  const edges = Object.fromEntries(ids.slice(1).map((id, i) => [ids[i], [id]]))
  expect(graph(ids, edges).path()).toEqual(ids)
})
