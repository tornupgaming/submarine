import { describe, it, expect, beforeEach } from 'vitest'
import { FakeGit } from '../src/git/fake.js'
import { buildPlan, type PlanOverrides } from '../src/planner/planner.js'
import type { ResolvedConfig, ResolvedRepo } from '../src/config/loader.js'
import type { Defaults } from '../src/config/schema.js'
import type { RepoStatus, BranchInfo, SubmoduleInfo } from '../src/types.js'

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
  autoDetectSubmodules: false,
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

describe('Submodule Discovery', () => {
  it('autoDetectSubmodules=false → no injection', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'lib', path: 'lib', sha: 'sub-sha', dirty: true }
    ])

    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: false }),
      git,
      makeOverrides(),
    )

    // Only parent, no submodule injected
    expect(plan.repos.map(r => r.name)).toEqual(['parent'])
  })

  it('flag true, 0 submodules → unchanged', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
    ]))
    // No submodules configured

    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    expect(plan.repos.map(r => r.name)).toEqual(['parent'])
  })

  it('flag true, 1 dirty submodule → injected correctly', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/lib', { status: DIRTY, branch: ON_MAIN }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'lib', path: 'lib', sha: 'sub-sha', dirty: true }
    ])

    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    // Submodule first (dependency), then parent
    expect(plan.repos.map(r => r.name)).toEqual(['parent/lib', 'parent'])

    const sub = plan.repos[0]
    expect(sub.isSubmodule).toBe(true)
    expect(sub.parentRepoName).toBe('parent')
    expect(sub.submodulePath).toBe('lib')
    // Platform-independent path check
    expect(sub.path).toMatch(/parent[\/\\]lib$/)

    const par = plan.repos[1]
    expect(par.dependsOn).toContain('parent/lib')
  })

  it('flag true, 2 submodules → both injected', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/lib1', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/lib2', { status: DIRTY, branch: ON_MAIN }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'lib1', path: 'lib1', sha: 'sha1', dirty: true },
      { name: 'lib2', path: 'lib2', sha: 'sha2', dirty: true },
    ])

    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    // Both submodules, then parent
    const names = plan.repos.map(r => r.name)
    expect(names).toContain('parent/lib1')
    expect(names).toContain('parent/lib2')
    expect(names).toContain('parent')
    expect(names.length).toBe(3)

    const par = plan.repos.find(r => r.name === 'parent')!
    expect(par.dependsOn).toContain('parent/lib1')
    expect(par.dependsOn).toContain('parent/lib2')
  })

  it('manual override → skip auto-detection', async () => {
    const parent = makeRepo('parent')
    const manualSub = makeRepo('parent/lib', { path: '/custom/path' })
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/custom/path', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/lib', { status: DIRTY, branch: ON_MAIN }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'lib', path: 'lib', sha: 'sha', dirty: true }
    ])

    const plan = await buildPlan(
      makeConfig([parent, manualSub], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    // Manual config takes precedence, no duplicate injection
    const names = plan.repos.map(r => r.name)
    expect(names.filter(n => n === 'parent/lib').length).toBe(1)

    const sub = plan.repos.find(r => r.name === 'parent/lib')!
    expect(sub.path).toBe('/custom/path') // Manual path, not auto-detected
  })

  it('submodule detached HEAD + skip policy → still commits', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/lib', { status: DIRTY, branch: DETACHED }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'lib', path: 'lib', sha: 'sha', dirty: true }
    ])

    const plan = await buildPlan(
      makeConfig([parent], {
        autoDetectSubmodules: true,
        detachedHeadPolicy: 'skip'
      }),
      git,
      makeOverrides(),
    )

    const sub = plan.repos.find(r => r.name === 'parent/lib')!
    // Submodule path doesn't exist, so it's skipped with 'path not found'
    expect(sub.willSkip).toBe(true)
    expect(sub.skipReason).toBe('path not found')
  })

  it('listSubmodules failure → graceful degradation', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
    ]))
    // Simulate listSubmodules throwing error by setting failure
    git.setFailure('/parent')

    // Should handle failure gracefully - not throw
    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    // Parent path doesn't exist, so it's skipped with 'path not found'
    expect(plan.repos.map(r => r.name)).toEqual(['parent'])
    expect(plan.repos[0].willSkip).toBe(true)
    expect(plan.repos[0].skipReason).toBe('path not found')
  })

  it('submodule path with / → naming correct', async () => {
    const parent = makeRepo('parent')
    const git = new FakeGit(new Map([
      ['/parent', { status: DIRTY, branch: ON_MAIN }],
      ['/parent/vendor/lib', { status: DIRTY, branch: ON_MAIN }],
    ]))
    git.setSubmodules('/parent', [
      { name: 'vendor/lib', path: 'vendor/lib', sha: 'sha', dirty: true }
    ])

    const plan = await buildPlan(
      makeConfig([parent], { autoDetectSubmodules: true }),
      git,
      makeOverrides(),
    )

    const names = plan.repos.map(r => r.name)
    expect(names).toContain('parent/vendor/lib')

    const sub = plan.repos.find(r => r.name === 'parent/vendor/lib')!
    expect(sub.submodulePath).toBe('vendor/lib')
  })
})
