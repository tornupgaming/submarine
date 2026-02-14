import { describe, it, expect, vi, beforeEach } from 'vitest'
import { FakeGit } from '../src/git/fake.js'
import { scanRepos, type ScanOptions } from '../src/planner/scanner.js'
import { buildPlan, type PlanOverrides } from '../src/planner/planner.js'
import type { ResolvedConfig, ResolvedRepo } from '../src/config/loader.js'
import type { Defaults } from '../src/config/schema.js'
import type { RepoStatus, BranchInfo } from '../src/types.js'

// Mock fs/promises so scanner's path check is controllable
vi.mock('fs/promises', () => ({
  access: vi.fn().mockResolvedValue(undefined),
  constants: { F_OK: 0 },
}))

import { access } from 'fs/promises'
const mockAccess = vi.mocked(access)

// -- Helpers --

const CLEAN: RepoStatus = {
  dirty: false, staged: 0, modified: 0, untracked: 0,
  conflicted: false, rebasing: false,
}
const DIRTY: RepoStatus = {
  dirty: true, staged: 1, modified: 0, untracked: 0,
  conflicted: false, rebasing: false,
}
const ON_MAIN: BranchInfo = { name: 'main', detached: false, sha: 'abc123' }
const DETACHED: BranchInfo = { name: null, detached: true, sha: 'def456' }

function makeRepo(name: string, overrides: Partial<ResolvedRepo> = {}): ResolvedRepo {
  return {
    name,
    path: `/${name}`,
    dependsOn: [],
    enabled: true,
    ...overrides,
  }
}

const DEFAULT_DEFAULTS: Defaults = {
  addStrategy: 'tracked',
  commitMessage: null,
  skipClean: true,
  failFast: false,
  detachedHeadPolicy: 'skip',
}

function makeConfig(repos: ResolvedRepo[], defaults: Partial<Defaults> = {}): ResolvedConfig {
  return {
    repos,
    defaults: { ...DEFAULT_DEFAULTS, ...defaults },
  }
}

function makeOverrides(overrides: Partial<PlanOverrides> = {}): PlanOverrides {
  return {
    message: 'test commit',
    dryRun: false,
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  // Default: all paths exist
  mockAccess.mockResolvedValue(undefined)
})

// -- Scanner tests --

describe('scanRepos', () => {
  it('E1: marks all repos willSkip when no changes and skipClean=true', async () => {
    const repos = [makeRepo('A'), makeRepo('B')]
    const git = new FakeGit(new Map([
      ['/A', { status: CLEAN, branch: ON_MAIN }],
      ['/B', { status: CLEAN, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig(repos),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result).toHaveLength(2)
    expect(result.every(r => r.willSkip)).toBe(true)
    expect(result.every(r => r.skipReason === 'no changes')).toBe(true)
  })

  it('E2: changes in dep but not parent - dep active, parent skipped', async () => {
    const parent = makeRepo('parent', { dependsOn: ['dep'] })
    const dep = makeRepo('dep')
    const git = new FakeGit(new Map([
      ['/parent', { status: CLEAN, branch: ON_MAIN }],
      ['/dep', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig([parent, dep]),
      git,
      detachedHeadPolicy: 'skip',
    })

    const depScan = result.find(r => r.config.name === 'dep')!
    const parentScan = result.find(r => r.config.name === 'parent')!
    expect(depScan.willSkip).toBe(false)
    expect(parentScan.willSkip).toBe(true)
    expect(parentScan.skipReason).toBe('no changes')
  })

  it('E3: changes in parent but not dep - parent active, dep skipped', async () => {
    const parent = makeRepo('parent', { dependsOn: ['dep'] })
    const dep = makeRepo('dep')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/dep', { status: CLEAN, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig([parent, dep]),
      git,
      detachedHeadPolicy: 'skip',
    })

    const depScan = result.find(r => r.config.name === 'dep')!
    const parentScan = result.find(r => r.config.name === 'parent')!
    expect(parentScan.willSkip).toBe(false)
    expect(depScan.willSkip).toBe(true)
  })

  it('E5: detached HEAD with skip policy marks willSkip', async () => {
    const repo = makeRepo('A')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: DETACHED }],
    ]))

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toBe('detached HEAD')
  })

  it('E5: detached HEAD with error policy throws', async () => {
    const repo = makeRepo('A')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: DETACHED }],
    ]))

    await expect(scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'error',
    })).rejects.toThrow('Detached HEAD')
  })

  it('E5: detached HEAD with commit policy does not skip', async () => {
    const repo = makeRepo('A')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: DETACHED }],
    ]))

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'commit',
    })

    expect(result[0].willSkip).toBe(false)
  })

  it('E9: rebase in progress marks willSkip', async () => {
    const repo = makeRepo('A')
    const rebasing: RepoStatus = { ...DIRTY, rebasing: true }
    const git = new FakeGit(new Map([
      ['/A', { status: rebasing, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toBe('rebase in progress')
  })

  it('E9: merge conflict marks willSkip', async () => {
    const repo = makeRepo('A')
    const conflicted: RepoStatus = { ...DIRTY, conflicted: true }
    const git = new FakeGit(new Map([
      ['/A', { status: conflicted, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toBe('merge conflict')
  })

  it('E10: wrong branch marks willSkip', async () => {
    const repo = makeRepo('A', { branch: 'develop' })
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toContain('branch mismatch')
  })

  it('I5: path not found marks willSkip', async () => {
    mockAccess.mockRejectedValueOnce(new Error('ENOENT'))

    const repo = makeRepo('missing')
    const git = new FakeGit()

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toBe('path not found')
  })

  it('not a git repo marks willSkip', async () => {
    const repo = makeRepo('A')
    const git = new FakeGit() // no state configured -> throws
    git.setFailure('/A')

    const result = await scanRepos({
      config: makeConfig([repo]),
      git,
      detachedHeadPolicy: 'skip',
    })

    expect(result[0].willSkip).toBe(true)
    expect(result[0].skipReason).toBe('not a git repo')
  })
})

// -- Planner (buildPlan) tests --

describe('buildPlan', () => {
  it('builds plan in dependency order', async () => {
    const a = makeRepo('A')
    const b = makeRepo('B', { dependsOn: ['A'] })
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
      ['/B', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const plan = await buildPlan(
      makeConfig([b, a]),
      git,
      makeOverrides(),
    )

    expect(plan.repos.map(r => r.name)).toEqual(['A', 'B'])
    expect(plan.repos[0].order).toBe(0)
    expect(plan.repos[1].order).toBe(1)
  })

  it('--only filters to specified repos', async () => {
    const a = makeRepo('A')
    const b = makeRepo('B')
    const c = makeRepo('C')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
      ['/B', { status: DIRTY, branch: ON_MAIN }],
      ['/C', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const plan = await buildPlan(
      makeConfig([a, b, c]),
      git,
      makeOverrides({ only: ['A', 'C'] }),
    )

    expect(plan.repos.map(r => r.name)).toEqual(['A', 'C'])
  })

  it('--exclude removes specified repos', async () => {
    const a = makeRepo('A')
    const b = makeRepo('B')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
      ['/B', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const plan = await buildPlan(
      makeConfig([a, b]),
      git,
      makeOverrides({ exclude: ['B'] }),
    )

    expect(plan.repos.map(r => r.name)).toEqual(['A'])
  })

  it('plan carries message and dryRun from overrides', async () => {
    const a = makeRepo('A')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const plan = await buildPlan(
      makeConfig([a]),
      git,
      makeOverrides({ message: 'wip', dryRun: true }),
    )

    expect(plan.message).toBe('wip')
    expect(plan.dryRun).toBe(true)
  })

  it('override addStrategy applies to all repos', async () => {
    const a = makeRepo('A')
    const git = new FakeGit(new Map([
      ['/A', { status: DIRTY, branch: ON_MAIN }],
    ]))

    const plan = await buildPlan(
      makeConfig([a]),
      git,
      makeOverrides({ addStrategy: 'all' }),
    )

    expect(plan.repos[0].addStrategy).toBe('all')
  })
})
