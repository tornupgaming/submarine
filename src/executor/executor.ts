import type { ExecutionPlan, PlannedRepo, CommitResult } from '../types.js'
import type { GitPort } from '../git/port.js'

export interface ExecutorOptions {
  failFast: boolean
  verbose: boolean
  onProgress?: (event: ProgressEvent) => void
}

export type ProgressEventType = 'start' | 'skip' | 'add' | 'commit' | 'success' | 'error'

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

      results.push({
        repoName: repo.name,
        sha,
        skipped: false
      })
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
