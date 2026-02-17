import type { ExecutionPlan, PlannedRepo, CommitResult } from '../types.js'
import type { GitPort } from '../git/port.js'

export interface ExecutorOptions {
  failFast: boolean
  verbose: boolean
  onProgress?: (event: ProgressEvent) => void
}

export type ProgressEventType = 'start' | 'skip' | 'add' | 'commit' | 'success' | 'sha-update' | 'submodule-sync' | 'error'

export interface ProgressEvent {
  type: ProgressEventType
  repo: PlannedRepo
  index: number
  total: number
  sha?: string
  error?: string
}

export async function executePlan(
  plan: ExecutionPlan,
  git: GitPort,
  options: ExecutorOptions
): Promise<CommitResult[]> {
  const results: CommitResult[] = []
  const total = plan.repos.length
  const stagedParentRefs = new Set<string>()
  const submodulesByKey = buildSubmoduleKeyIndex(plan.repos)

  for (let i = 0; i < plan.repos.length; i++) {
    const repo = plan.repos[i]
    const index = i

    // Emit start event
    options.onProgress?.({
      type: 'start',
      repo,
      index,
      total
    })

    // Submodule ref updates can make initially clean parents committable.
    if (repo.willSkip && repo.skipReason === 'no changes' && stagedParentRefs.has(repo.name)) {
      repo.willSkip = false
      repo.skipReason = undefined
    }

    // Skip if flagged
    if (repo.willSkip) {
      options.onProgress?.({
        type: 'skip',
        repo,
        index,
        total
      })

      results.push({
        repoName: repo.name,
        sha: null,
        skipped: true,
        skipReason: repo.skipReason
      })
      continue
    }

    try {
      // Add files
      options.onProgress?.({
        type: 'add',
        repo,
        index,
        total
      })
      await git.add(repo.path, repo.addStrategy)

      // Commit
      options.onProgress?.({
        type: 'commit',
        repo,
        index,
        total
      })
      const sha = await git.commit(repo.path, plan.message)

      // Success
      options.onProgress?.({
        type: 'success',
        repo,
        index,
        total,
        sha
      })

      // Push success result BEFORE addPaths (which might fail)
      results.push({
        repoName: repo.name,
        sha,
        skipped: false
      })

      // Stage updated SHA in parent repo
      if (repo.isSubmodule && repo.parentRepoName && repo.submodulePath) {
        const parentRepo = plan.repos.find(r => r.name === repo.parentRepoName)
        if (parentRepo) {
          options.onProgress?.({
            type: 'sha-update',
            repo,
            index,
            total,
          })
          await git.addPaths(parentRepo.path, [repo.submodulePath])
          stagedParentRefs.add(parentRepo.name)
        }

        // Sync same submodule in other parents, then stage their refs too.
        const siblings = repo.submoduleKey ? (submodulesByKey.get(repo.submoduleKey) ?? []) : []
        for (const sibling of siblings) {
          if (sibling.name === repo.name) continue
          if (!sibling.parentRepoName || !sibling.submodulePath) continue

          // Hard-skip submodules are intentionally not modified.
          if (sibling.willSkip && sibling.skipReason && sibling.skipReason !== 'no changes') continue

          options.onProgress?.({
            type: 'submodule-sync',
            repo: sibling,
            index,
            total,
            sha,
          })

          await git.syncSubmoduleToSha(sibling.path, repo.path, sha)

          const siblingParent = plan.repos.find(r => r.name === sibling.parentRepoName)
          if (!siblingParent) continue

          options.onProgress?.({
            type: 'sha-update',
            repo: sibling,
            index,
            total,
          })
          await git.addPaths(siblingParent.path, [sibling.submodulePath])
          stagedParentRefs.add(siblingParent.name)
        }
      }
    } catch (err) {
      const error = err instanceof Error ? err.message : String(err)

      options.onProgress?.({
        type: 'error',
        repo,
        index,
        total,
        error
      })

      results.push({
        repoName: repo.name,
        sha: null,
        skipped: false,
        error
      })

      if (options.failFast) {
        break
      }
    }
  }

  return results
}

function buildSubmoduleKeyIndex(repos: PlannedRepo[]): Map<string, PlannedRepo[]> {
  const byKey = new Map<string, PlannedRepo[]>()

  for (const repo of repos) {
    if (!repo.isSubmodule || !repo.submoduleKey) continue
    const group = byKey.get(repo.submoduleKey) ?? []
    group.push(repo)
    byKey.set(repo.submoduleKey, group)
  }

  return byKey
}
