import { access, constants } from 'fs/promises'
import type { ResolvedConfig, ResolvedRepo } from '../config/loader.js'
import type { GitPort } from '../git/port.js'
import type { RepoStatus, BranchInfo, DetachedHeadPolicy } from '../types.js'

export interface ScanOptions {
  config: ResolvedConfig
  git: GitPort
  detachedHeadPolicy: DetachedHeadPolicy
}

export interface ScannedRepo {
  config: ResolvedRepo
  status: RepoStatus
  branch: BranchInfo
  willSkip: boolean
  skipReason?: string
}

const NULL_STATUS: RepoStatus = {
  dirty: false, staged: 0, modified: 0, untracked: 0,
  conflicted: false, rebasing: false,
}

const NULL_BRANCH: BranchInfo = {
  name: null, detached: false, sha: '',
}

/**
 * Scan configured repos for git status, branch info, and skip eligibility.
 * Only scans enabled repos.
 */
export async function scanRepos(options: ScanOptions): Promise<ScannedRepo[]> {
  const { config, git, detachedHeadPolicy } = options
  const results: ScannedRepo[] = []

  for (const repo of config.repos) {
    if (repo.enabled === false) continue

    // Step 1: path exists?
    const pathExists = await checkPath(repo.path)
    if (!pathExists) {
      results.push({
        config: repo,
        status: NULL_STATUS,
        branch: NULL_BRANCH,
        willSkip: true,
        skipReason: 'path not found',
      })
      continue
    }

    // Step 2: git status (validates git repo)
    let status: RepoStatus
    try {
      status = await git.status(repo.path)
    } catch {
      results.push({
        config: repo,
        status: NULL_STATUS,
        branch: NULL_BRANCH,
        willSkip: true,
        skipReason: 'not a git repo',
      })
      continue
    }

    // Step 3: git branch
    const branch = await git.branch(repo.path)

    // Step 4: detached HEAD check
    if (branch.detached) {
      // Auto-detected submodules bypass detached HEAD policy
      const effectivePolicy = repo._isSubmodule ? 'commit' : detachedHeadPolicy

      if (effectivePolicy === 'skip') {
        results.push({
          config: repo, status, branch,
          willSkip: true, skipReason: 'detached HEAD',
        })
        continue
      }
      if (effectivePolicy === 'error') {
        throw new Error(`Detached HEAD in ${repo.name} (${repo.path})`)
      }
      // policy === 'commit': fall through
    }

    // Step 5: branch mismatch
    if (repo.branch && branch.name !== repo.branch) {
      results.push({
        config: repo, status, branch,
        willSkip: true,
        skipReason: `branch mismatch: expected ${repo.branch}, on ${branch.name ?? 'detached'}`,
      })
      continue
    }

    // Step 6: conflicted or rebasing
    if (status.conflicted || status.rebasing) {
      results.push({
        config: repo, status, branch,
        willSkip: true,
        skipReason: status.conflicted ? 'merge conflict' : 'rebase in progress',
      })
      continue
    }

    // Step 7: clean + skipClean
    if (!status.dirty && config.defaults.skipClean) {
      results.push({
        config: repo, status, branch,
        willSkip: true, skipReason: 'no changes',
      })
      continue
    }

    // Repo will be committed
    results.push({
      config: repo, status, branch,
      willSkip: false,
    })
  }

  return results
}

async function checkPath(p: string): Promise<boolean> {
  try {
    await access(p, constants.F_OK)
    return true
  } catch {
    return false
  }
}
