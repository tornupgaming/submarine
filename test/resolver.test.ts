import { describe, it, expect } from 'vitest'
import { topologicalSort, CycleError } from '../src/planner/resolver.js'
import type { ResolvedRepo } from '../src/config/loader.js'

function repo(name: string, dependsOn: string[] = []): ResolvedRepo {
  return {
    name,
    path: `/${name}`,
    dependsOn,
    enabled: true,
  }
}

describe('topologicalSort', () => {
  it('sorts linear chain A->B->C (leaves first)', () => {
    const a = repo('A')
    const b = repo('B', ['A'])
    const c = repo('C', ['B'])

    const result = topologicalSort([c, b, a])
    const names = result.map(r => r.name)

    expect(names).toEqual(['A', 'B', 'C'])
  })

  it('sorts diamond: A->B, A->C, B->D, C->D', () => {
    const a = repo('A')
    const b = repo('B', ['A'])
    const c = repo('C', ['A'])
    const d = repo('D', ['B', 'C'])

    const result = topologicalSort([d, c, b, a])
    const names = result.map(r => r.name)

    // A must come before B and C; B and C before D
    expect(names.indexOf('A')).toBeLessThan(names.indexOf('B'))
    expect(names.indexOf('A')).toBeLessThan(names.indexOf('C'))
    expect(names.indexOf('B')).toBeLessThan(names.indexOf('D'))
    expect(names.indexOf('C')).toBeLessThan(names.indexOf('D'))
  })

  it('throws CycleError for A->B->A', () => {
    const a = repo('A', ['B'])
    const b = repo('B', ['A'])

    expect(() => topologicalSort([a, b])).toThrow(CycleError)
  })

  it('detects self-dependency A->A', () => {
    const a = repo('A', ['A'])

    expect(() => topologicalSort([a])).toThrow(CycleError)
  })

  it('returns [] for empty input', () => {
    expect(topologicalSort([])).toEqual([])
  })
})
