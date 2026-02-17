import { describe, it, expect } from 'vitest'
import { executePlan, type ProgressEvent } from '../src/executor/executor.js'
import type { ExecutionPlan, PlannedRepo, CommitResult, BranchInfo, RepoStatus, SubmoduleInfo } from '../src/types.js'
import type { GitPort, AddStrategy } from '../src/git/port.js'

// Test fake
class FakeGit implements GitPort {
  calls: Array<{ method: string; args: any[] }> = []
  commitShas: Map<string, string> = new Map()
  shouldFail: Map<string, string> = new Map()

  async status(repoPath: string): Promise<RepoStatus> {
    this.calls.push({ method: 'status', args: [repoPath] })
    return {
      dirty: false,
      staged: 0,
      modified: 0,
      untracked: 0,
      conflicted: false,
      rebasing: false
    }
  }

  async branch(repoPath: string): Promise<BranchInfo> {
    this.calls.push({ method: 'branch', args: [repoPath] })
    return {
      name: 'main',
      detached: false,
      sha: 'abc123'
    }
  }

  async add(repoPath: string, strategy: AddStrategy): Promise<void> {
    this.calls.push({ method: 'add', args: [repoPath, strategy] })
    const error = this.shouldFail.get(repoPath)
    if (error) {
      throw new Error(error)
    }
  }

  async commit(repoPath: string, message: string): Promise<string> {
    this.calls.push({ method: 'commit', args: [repoPath, message] })
    const error = this.shouldFail.get(repoPath)
    if (error) {
      throw new Error(error)
    }
    return this.commitShas.get(repoPath) || 'default-sha'
  }

  async listSubmodules(repoPath: string): Promise<SubmoduleInfo[]> {
    return []
  }

  async addPaths(repoPath: string, paths: string[]): Promise<void> {
    this.calls.push({ method: 'addPaths', args: [repoPath, paths] })
    const error = this.shouldFail.get(repoPath)
    if (error) {
      throw new Error(error)
    }
  }

  async syncSubmoduleToSha(repoPath: string, sourceRepoPath: string, sha: string): Promise<void> {
    this.calls.push({ method: 'syncSubmoduleToSha', args: [repoPath, sourceRepoPath, sha] })
    const error = this.shouldFail.get(repoPath)
    if (error) {
      throw new Error(error)
    }
  }
}

function makePlannedRepo(
  name: string,
  order: number,
  addStrategy: AddStrategy = 'all',
  willSkip = false,
  skipReason?: string
): PlannedRepo {
  return {
    name,
    path: `/repos/${name}`,
    order,
    branch: { name: 'main', detached: false, sha: 'abc' },
    status: {
      dirty: true,
      staged: 0,
      modified: 1,
      untracked: 0,
      conflicted: false,
      rebasing: false
    },
    addStrategy,
    willSkip,
    skipReason,
    dependsOn: []
  }
}

describe('Executor', () => {
  it('submodule commit → addPaths called on parent', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/parent', 'parent-sha')
    git.commitShas.set('/repos/parent/lib', 'lib-sha')

    const plan: ExecutionPlan = {
      repos: [
        {
          ...makePlannedRepo('parent/lib', 0),
          isSubmodule: true,
          parentRepoName: 'parent',
          submodulePath: 'lib',
        },
        makePlannedRepo('parent', 1),
      ],
      message: 'test commit',
      dryRun: false
    }

    await executePlan(plan, git, { failFast: false, verbose: false })

    // Verify addPaths was called after submodule commit
    const addPathsCalls = git.calls.filter(c => c.method === 'addPaths')
    expect(addPathsCalls).toHaveLength(1)
    expect(addPathsCalls[0].args[0]).toBe('/repos/parent')
    expect(addPathsCalls[0].args[1]).toEqual(['lib'])
  })

  it('non-submodule → no addPaths', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')

    const plan: ExecutionPlan = {
      repos: [makePlannedRepo('repo-a', 0)],
      message: 'test commit',
      dryRun: false
    }

    await executePlan(plan, git, { failFast: false, verbose: false })

    const addPathsCalls = git.calls.filter(c => c.method === 'addPaths')
    expect(addPathsCalls).toHaveLength(0)
  })

  it('sha-update event fires', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/parent', 'parent-sha')
    git.commitShas.set('/repos/parent/lib', 'lib-sha')

    const plan: ExecutionPlan = {
      repos: [
        {
          ...makePlannedRepo('parent/lib', 0),
          isSubmodule: true,
          parentRepoName: 'parent',
          submodulePath: 'lib',
        },
        makePlannedRepo('parent', 1),
      ],
      message: 'test commit',
      dryRun: false
    }

    const events: ProgressEvent[] = []
    await executePlan(plan, git, {
      failFast: false,
      verbose: false,
      onProgress: (e) => events.push(e)
    })

    const shaUpdateEvents = events.filter(e => e.type === 'sha-update')
    expect(shaUpdateEvents).toHaveLength(1)
    expect(shaUpdateEvents[0].repo.name).toBe('parent/lib')
  })

  it('addPaths failure → error result', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/parent/lib', 'lib-sha')
    git.shouldFail.set('/repos/parent', 'addPaths failed')

    const plan: ExecutionPlan = {
      repos: [
        {
          ...makePlannedRepo('parent/lib', 0),
          isSubmodule: true,
          parentRepoName: 'parent',
          submodulePath: 'lib',
        },
        makePlannedRepo('parent', 1),
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: false, verbose: false })

    // Submodule commits successfully, but addPaths fails
    expect(results[0]).toEqual({ repoName: 'parent/lib', sha: 'lib-sha', skipped: false })
    // Parent commit fails due to addPaths error
    expect(results[1].error).toBe('addPaths failed')
  })

  it('multiple submodules → both stage SHA', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/parent', 'parent-sha')
    git.commitShas.set('/repos/parent/lib1', 'lib1-sha')
    git.commitShas.set('/repos/parent/lib2', 'lib2-sha')

    const plan: ExecutionPlan = {
      repos: [
        {
          ...makePlannedRepo('parent/lib1', 0),
          isSubmodule: true,
          parentRepoName: 'parent',
          submodulePath: 'lib1',
        },
        {
          ...makePlannedRepo('parent/lib2', 1),
          isSubmodule: true,
          parentRepoName: 'parent',
          submodulePath: 'lib2',
        },
        makePlannedRepo('parent', 2),
      ],
      message: 'test commit',
      dryRun: false
    }

    await executePlan(plan, git, { failFast: false, verbose: false })

    const addPathsCalls = git.calls.filter(c => c.method === 'addPaths')
    expect(addPathsCalls).toHaveLength(2)
    expect(addPathsCalls[0].args[1]).toEqual(['lib1'])
    expect(addPathsCalls[1].args[1]).toEqual(['lib2'])
  })

  it('executes repos in plan order', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.commitShas.set('/repos/repo-b', 'sha-b')
    git.commitShas.set('/repos/repo-c', 'sha-c')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1),
        makePlannedRepo('repo-c', 2)
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: false, verbose: false })

    // Verify execution order
    expect(git.calls.map(c => c.method)).toEqual([
      'add', 'commit',
      'add', 'commit',
      'add', 'commit'
    ])
    expect(git.calls[0].args[0]).toBe('/repos/repo-a')
    expect(git.calls[2].args[0]).toBe('/repos/repo-b')
    expect(git.calls[4].args[0]).toBe('/repos/repo-c')

    expect(results).toHaveLength(3)
    expect(results[0]).toEqual({ repoName: 'repo-a', sha: 'sha-a', skipped: false })
    expect(results[1]).toEqual({ repoName: 'repo-b', sha: 'sha-b', skipped: false })
    expect(results[2]).toEqual({ repoName: 'repo-c', sha: 'sha-c', skipped: false })
  })

  it('skips repos with willSkip=true', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.commitShas.set('/repos/repo-c', 'sha-c')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1, 'all', true, 'clean'),
        makePlannedRepo('repo-c', 2)
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: false, verbose: false })

    // Verify repo-b was skipped
    expect(git.calls.map(c => c.method)).toEqual([
      'add', 'commit',
      'add', 'commit'
    ])
    expect(git.calls[0].args[0]).toBe('/repos/repo-a')
    expect(git.calls[2].args[0]).toBe('/repos/repo-c')

    expect(results).toHaveLength(3)
    expect(results[0]).toEqual({ repoName: 'repo-a', sha: 'sha-a', skipped: false })
    expect(results[1]).toEqual({ repoName: 'repo-b', sha: null, skipped: true, skipReason: 'clean' })
    expect(results[2]).toEqual({ repoName: 'repo-c', sha: 'sha-c', skipped: false })
  })

  it('calls correct addStrategy per repo', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.commitShas.set('/repos/repo-b', 'sha-b')
    git.commitShas.set('/repos/repo-c', 'sha-c')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0, 'all'),
        makePlannedRepo('repo-b', 1, 'tracked'),
        makePlannedRepo('repo-c', 2, 'staged')
      ],
      message: 'test commit',
      dryRun: false
    }

    await executePlan(plan, git, { failFast: false, verbose: false })

    const addCalls = git.calls.filter(c => c.method === 'add')
    expect(addCalls[0].args[1]).toBe('all')
    expect(addCalls[1].args[1]).toBe('tracked')
    expect(addCalls[2].args[1]).toBe('staged')
  })

  it('failFast=true stops on first error', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.shouldFail.set('/repos/repo-b', 'commit failed')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1),
        makePlannedRepo('repo-c', 2)
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: true, verbose: false })

    // Should stop after repo-b fails
    expect(results).toHaveLength(2)
    expect(results[0]).toEqual({ repoName: 'repo-a', sha: 'sha-a', skipped: false })
    expect(results[1]).toEqual({ repoName: 'repo-b', sha: null, skipped: false, error: 'commit failed' })

    // repo-c should not be attempted
    const repoCCalls = git.calls.filter(c => c.args[0] === '/repos/repo-c')
    expect(repoCCalls).toHaveLength(0)
  })

  it('failFast=false continues after error', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.shouldFail.set('/repos/repo-b', 'commit failed')
    git.commitShas.set('/repos/repo-c', 'sha-c')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1),
        makePlannedRepo('repo-c', 2)
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: false, verbose: false })

    // Should continue to repo-c after repo-b fails
    expect(results).toHaveLength(3)
    expect(results[0]).toEqual({ repoName: 'repo-a', sha: 'sha-a', skipped: false })
    expect(results[1]).toEqual({ repoName: 'repo-b', sha: null, skipped: false, error: 'commit failed' })
    expect(results[2]).toEqual({ repoName: 'repo-c', sha: 'sha-c', skipped: false })
  })

  it('progress events fire in correct order', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.commitShas.set('/repos/repo-b', 'sha-b')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1, 'all', true, 'clean')
      ],
      message: 'test commit',
      dryRun: false
    }

    const events: ProgressEvent[] = []
    await executePlan(plan, git, {
      failFast: false,
      verbose: false,
      onProgress: (e) => events.push(e)
    })

    // repo-a: start -> add -> commit -> success
    // repo-b: start -> skip
    expect(events.map(e => ({ type: e.type, repo: e.repo.name }))).toEqual([
      { type: 'start', repo: 'repo-a' },
      { type: 'add', repo: 'repo-a' },
      { type: 'commit', repo: 'repo-a' },
      { type: 'success', repo: 'repo-a' },
      { type: 'start', repo: 'repo-b' },
      { type: 'skip', repo: 'repo-b' }
    ])

    expect(events[3].sha).toBe('sha-a')
  })

  it('returns correct CommitResult array', async () => {
    const git = new FakeGit()
    git.commitShas.set('/repos/repo-a', 'sha-a')
    git.shouldFail.set('/repos/repo-b', 'failed')
    git.commitShas.set('/repos/repo-d', 'sha-d')

    const plan: ExecutionPlan = {
      repos: [
        makePlannedRepo('repo-a', 0),
        makePlannedRepo('repo-b', 1),
        makePlannedRepo('repo-c', 2, 'all', true, 'detached'),
        makePlannedRepo('repo-d', 3)
      ],
      message: 'test commit',
      dryRun: false
    }

    const results = await executePlan(plan, git, { failFast: false, verbose: false })

    expect(results).toEqual([
      { repoName: 'repo-a', sha: 'sha-a', skipped: false },
      { repoName: 'repo-b', sha: null, skipped: false, error: 'failed' },
      { repoName: 'repo-c', sha: null, skipped: true, skipReason: 'detached' },
      { repoName: 'repo-d', sha: 'sha-d', skipped: false }
    ])
  })
})
