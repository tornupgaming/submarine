import type { ResolvedRepo } from '../config/loader.js'

export class CycleError extends Error {
  constructor(public cycle: string[]) {
    super(`Circular dependency detected: ${cycle.join(' -> ')}`)
    this.name = 'CycleError'
  }
}

/**
 * Topological sort using Kahn's algorithm.
 * Returns repos in dependency order (leaves first).
 * Throws CycleError if circular dependencies detected.
 */
export function topologicalSort(repos: ResolvedRepo[]): ResolvedRepo[] {
  if (repos.length === 0) return []

  const byName = new Map<string, ResolvedRepo>()
  for (const r of repos) byName.set(r.name, r)

  // Build in-degree map and adjacency (dependsOn -> dependents)
  const inDegree = new Map<string, number>()
  const dependents = new Map<string, string[]>() // dep -> repos that depend on it

  for (const r of repos) {
    inDegree.set(r.name, 0)
    dependents.set(r.name, [])
  }

  for (const r of repos) {
    for (const dep of r.dependsOn) {
      // Only count edges within the provided set
      if (byName.has(dep)) {
        inDegree.set(r.name, (inDegree.get(r.name) ?? 0) + 1)
        dependents.get(dep)!.push(r.name)
      }
    }
  }

  // Seed queue with zero in-degree nodes
  const queue: string[] = []
  for (const [name, deg] of inDegree) {
    if (deg === 0) queue.push(name)
  }

  const result: ResolvedRepo[] = []

  while (queue.length > 0) {
    const name = queue.shift()!
    result.push(byName.get(name)!)

    for (const dependent of dependents.get(name)!) {
      const newDeg = inDegree.get(dependent)! - 1
      inDegree.set(dependent, newDeg)
      if (newDeg === 0) queue.push(dependent)
    }
  }

  if (result.length < repos.length) {
    // Detect cycle for error message
    const remaining = repos.filter(r => !result.some(x => x.name === r.name))
    const cycle = detectCycle(remaining)
    throw new CycleError(cycle)
  }

  return result
}

/** Walk remaining nodes to extract one cycle for the error message. */
function detectCycle(remaining: ResolvedRepo[]): string[] {
  const names = new Set(remaining.map(r => r.name))
  const byName = new Map(remaining.map(r => [r.name, r]))

  const visited = new Set<string>()
  const path: string[] = []
  const inPath = new Set<string>()

  function dfs(name: string): string[] | null {
    if (inPath.has(name)) {
      const start = path.indexOf(name)
      return [...path.slice(start), name]
    }
    if (visited.has(name)) return null
    visited.add(name)
    inPath.add(name)
    path.push(name)

    const repo = byName.get(name)
    if (repo) {
      for (const dep of repo.dependsOn) {
        if (names.has(dep)) {
          const cycle = dfs(dep)
          if (cycle) return cycle
        }
      }
    }

    path.pop()
    inPath.delete(name)
    return null
  }

  for (const r of remaining) {
    const cycle = dfs(r.name)
    if (cycle) return cycle
  }

  // Fallback: just return all remaining names
  return remaining.map(r => r.name)
}
