import { resolve } from 'path'
import type { ResolvedConfig, ResolvedRepo } from '../config/loader.js'
import type { GitPort } from '../git/port.js'
import type { AddStrategy, ExecutionPlan, PlannedRepo, SubmoduleInfo } from '../types.js'
import { scanRepos, type ScannedRepo } from './scanner.js'
import { topologicalSort } from './resolver.js'

export interface PlanOverrides {
  message: string
  dryRun: boolean
  only?: string[]
  exclude?: string[]
  addStrategy?: AddStrategy
  failFast?: boolean
}

/**
 * Build an execution plan: filter repos, scan, sort, assemble.
 */
export async function buildPlan(
  config: ResolvedConfig,
  git: GitPort,
  overrides: PlanOverrides,
): Promise<ExecutionPlan> {
  // Step 1: apply --only and --exclude filters BEFORE scanning
  const filtered = filterRepos(config, overrides.only, overrides.exclude)

  // Step 1.5: discover submodules
  const discovered = await discoverSubmodules(filtered, git)

  // Step 2: scan repos for status/branch/skip
  const scanned = await scanRepos({
    config: discovered,
    git,
    detachedHeadPolicy: config.defaults.detachedHeadPolicy,
  })

  // Step 3: topological sort on the scanned configs
  const repoConfigs = scanned.map(s => s.config)
  const sorted = topologicalSort(repoConfigs)

  // Step 4: build PlannedRepo[] in sorted order
  const scannedByName = new Map<string, ScannedRepo>()
  for (const s of scanned) scannedByName.set(s.config.name, s)

  const repos: PlannedRepo[] = sorted.map((repo, i) => {
    const scan = scannedByName.get(repo.name)!
    return {
      name: repo.name,
      path: repo.path,
      order: i,
      branch: scan.branch,
      status: scan.status,
      addStrategy: overrides.addStrategy ?? repo.addStrategy ?? config.defaults.addStrategy,
      willSkip: scan.willSkip,
      skipReason: scan.skipReason,
      dependsOn: repo.dependsOn,
      isSubmodule: repo._isSubmodule,
      parentRepoName: repo._parentRepoName,
      submodulePath: repo._submodulePath,
    }
  })

  // Step 5: return plan
  return {
    repos,
    message: overrides.message,
    dryRun: overrides.dryRun,
  }
}

/** Filter config.repos by --only / --exclude. Returns new config with filtered repos. */
function filterRepos(
  config: ResolvedConfig,
  only?: string[],
  exclude?: string[],
): ResolvedConfig {
  let repos: ResolvedRepo[] = config.repos

  if (only && only.length > 0) {
    const set = new Set(only)
    repos = repos.filter(r => set.has(r.name))
  }

  if (exclude && exclude.length > 0) {
    const set = new Set(exclude)
    repos = repos.filter(r => !set.has(r.name))
  }

  return { ...config, repos }
}

async function discoverSubmodules(
  config: ResolvedConfig,
  git: GitPort,
): Promise<ResolvedConfig> {
  if (!config.defaults.autoDetectSubmodules) return config

  const extraRepos: ResolvedRepo[] = []
  const existingNames = new Set(config.repos.map(r => r.name))

  for (const repo of config.repos) {
    const subs = await git.listSubmodules(repo.path)

    for (const sub of subs) {
      const subName = `${repo.name}/${sub.name}`
      if (existingNames.has(subName)) continue

      const absPath = resolve(repo.path, sub.path)

      extraRepos.push({
        name: subName,
        path: absPath,
        dependsOn: [],
        enabled: true,
        addStrategy: config.defaults.addStrategy,
        _isSubmodule: true,
        _parentRepoName: repo.name,
        _submodulePath: sub.path,
      })

      // Mutate parent to depend on submodule
      repo.dependsOn = [...repo.dependsOn, subName]
      existingNames.add(subName)
    }
  }

  return { ...config, repos: [...config.repos, ...extraRepos] }
}
