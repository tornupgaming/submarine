import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { mkdtemp, writeFile, rm, mkdir } from 'fs/promises'
import { join } from 'path'
import { tmpdir } from 'os'
import { execFile } from 'child_process'
import { promisify } from 'util'
import { commitCommand } from '../src/commands/commit.js'
import { loadConfig, resolveConfig, ConfigError } from '../src/config/loader.js'
import { ExecGit } from '../src/git/exec.js'
import { buildPlan } from '../src/planner/planner.js'
import { CycleError } from '../src/planner/resolver.js'

const exec = promisify(execFile)

// Helper: create a temp dir with a unique prefix
async function makeTempDir(): Promise<string> {
  return mkdtemp(join(tmpdir(), 'sub-test-'))
}

// Helper: init a git repo with an initial commit so HEAD exists
async function initRepo(dir: string): Promise<void> {
  await exec('git', ['init'], { cwd: dir })
  await exec('git', ['config', 'user.email', 'test@test.com'], { cwd: dir })
  await exec('git', ['config', 'user.name', 'Test'], { cwd: dir })
  // Initial commit so HEAD exists
  await writeFile(join(dir, '.gitkeep'), '')
  await exec('git', ['add', '.'], { cwd: dir })
  await exec('git', ['commit', '-m', 'init'], { cwd: dir })
}

// Helper: get commit count
async function commitCount(dir: string): Promise<number> {
  const { stdout } = await exec('git', ['rev-list', '--count', 'HEAD'], { cwd: dir })
  return parseInt(stdout.trim(), 10)
}

// Helper: get last commit message
async function lastCommitMsg(dir: string): Promise<string> {
  const { stdout } = await exec('git', ['log', '-1', '--format=%s'], { cwd: dir })
  return stdout.trim()
}

// Helper: write a submarine.json config to a temp file
async function writeConfig(dir: string, config: object): Promise<string> {
  const path = join(dir, 'submarine.json')
  await writeFile(path, JSON.stringify(config, null, 2))
  return path
}

describe('Integration', () => {
  let tempDirs: string[] = []
  let gitConfigRestoreValue: string | null = null

  // Track all temp dirs for cleanup
  async function createTempDir(): Promise<string> {
    const dir = await makeTempDir()
    tempDirs.push(dir)
    return dir
  }

  beforeEach(async () => {
    tempDirs = []
    // Enable file:// protocol globally for submodule tests
    try {
      const { stdout } = await exec('git', ['config', '--global', 'protocol.file.allow'])
      gitConfigRestoreValue = stdout.trim()
    } catch {
      gitConfigRestoreValue = null
    }
    await exec('git', ['config', '--global', 'protocol.file.allow', 'always'])
  })

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true })
    }
    // Restore git config
    if (gitConfigRestoreValue !== null) {
      await exec('git', ['config', '--global', 'protocol.file.allow', gitConfigRestoreValue])
    } else {
      await exec('git', ['config', '--global', '--unset', 'protocol.file.allow']).catch(() => {})
    }
  })

  // -------------------------------------------------------
  // 1. Full pipeline - 3 repos, linear dependencies
  // -------------------------------------------------------
  it('commits repos with linear dependencies in order, skips clean repo', async () => {
    const repoA = await createTempDir()
    const repoB = await createTempDir()
    const repoC = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoA)
    await initRepo(repoB)
    await initRepo(repoC)

    // Dirty A and B (stage files), leave C clean
    await writeFile(join(repoA, 'a.txt'), 'hello A')
    await exec('git', ['add', 'a.txt'], { cwd: repoA })

    await writeFile(join(repoB, 'b.txt'), 'hello B')
    await exec('git', ['add', 'b.txt'], { cwd: repoB })

    // C has no changes - should be skipped (skipClean default = true)

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'A', path: repoA, dependsOn: [] },
        { name: 'B', path: repoB, dependsOn: ['A'] },
        { name: 'C', path: repoC, dependsOn: ['B'] },
      ],
      defaults: { addStrategy: 'staged' },
    })

    const code = await commitCommand({
      message: 'integration test',
      config: configPath,
    })

    expect(code).toBe(0)

    // A and B should have 2 commits (init + our commit)
    expect(await commitCount(repoA)).toBe(2)
    expect(await lastCommitMsg(repoA)).toBe('integration test')

    expect(await commitCount(repoB)).toBe(2)
    expect(await lastCommitMsg(repoB)).toBe('integration test')

    // C should still have only the init commit (skipped - clean)
    expect(await commitCount(repoC)).toBe(1)
  })

  // -------------------------------------------------------
  // 2. Dry run - no commits made
  // -------------------------------------------------------
  it('dry run makes no commits', async () => {
    const repo = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repo)
    await writeFile(join(repo, 'file.txt'), 'dirty')
    await exec('git', ['add', 'file.txt'], { cwd: repo })

    const countBefore = await commitCount(repo)

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'R', path: repo }],
    })

    const code = await commitCommand({
      message: 'should not commit',
      config: configPath,
      'dry-run': true,
    })

    expect(code).toBe(0)
    expect(await commitCount(repo)).toBe(countBefore)
  })

  // -------------------------------------------------------
  // 3. Circular dependency - aborts with CycleError
  // -------------------------------------------------------
  it('circular dependency throws CycleError', async () => {
    const repoA = await createTempDir()
    const repoB = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoA)
    await initRepo(repoB)

    // Make both dirty so they won't be skipped before toposort
    await writeFile(join(repoA, 'a.txt'), 'dirty')
    await exec('git', ['add', 'a.txt'], { cwd: repoA })
    await writeFile(join(repoB, 'b.txt'), 'dirty')
    await exec('git', ['add', 'b.txt'], { cwd: repoB })

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'A', path: repoA, dependsOn: ['B'] },
        { name: 'B', path: repoB, dependsOn: ['A'] },
      ],
      defaults: { addStrategy: 'staged' },
    })

    // Use buildPlan directly to catch CycleError (commitCommand catches and returns exit code)
    const raw = await loadConfig(configPath)
    const config = resolveConfig(raw)
    const git = new ExecGit()

    await expect(
      buildPlan(config, git, { message: 'test', dryRun: false })
    ).rejects.toThrow(CycleError)

    // Verify no commits were made
    expect(await commitCount(repoA)).toBe(1)
    expect(await commitCount(repoB)).toBe(1)
  })

  // -------------------------------------------------------
  // 4. Fail-fast mode
  // -------------------------------------------------------
  it('fail-fast stops after first error, skips remaining repos', async () => {
    const repoA = await createTempDir()
    const repoB = await createTempDir()
    const repoC = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoA)
    await initRepo(repoB)
    await initRepo(repoC)

    // A: dirty + staged (will commit fine)
    await writeFile(join(repoA, 'a.txt'), 'hello')
    await exec('git', ['add', 'a.txt'], { cwd: repoA })

    // B: create a merge conflict state so commit fails
    // Strategy: stage a file, then create MERGE_HEAD to simulate conflict
    // Simpler approach: use "staged" strategy on a repo with nothing staged but modified files
    // Actually, simplest: make B have staged changes but put repo in a conflicted state
    // The scanner will skip conflicted repos, so we need a different failure mode.
    // Better approach: use "staged" addStrategy, stage nothing, so git commit fails with "nothing to commit"
    await writeFile(join(repoB, 'b.txt'), 'hello')
    // Don't stage - only modify. With addStrategy=staged, nothing will be staged -> commit fails

    // C: dirty + staged (would commit if reached)
    await writeFile(join(repoC, 'c.txt'), 'hello')
    await exec('git', ['add', 'c.txt'], { cwd: repoC })

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'A', path: repoA, dependsOn: [] },
        { name: 'B', path: repoB, dependsOn: [] },
        { name: 'C', path: repoC, dependsOn: [] },
      ],
      defaults: {
        addStrategy: 'staged',
        skipClean: false, // don't skip clean repos - let them fail at commit
      },
    })

    const code = await commitCommand({
      message: 'fail-fast test',
      config: configPath,
      'fail-fast': true,
    })

    // Non-zero exit (failure count)
    expect(code).toBeGreaterThan(0)

    // A committed successfully
    expect(await commitCount(repoA)).toBe(2)
    expect(await lastCommitMsg(repoA)).toBe('fail-fast test')

    // B failed (nothing staged to commit) - still 1 commit
    expect(await commitCount(repoB)).toBe(1)

    // C not attempted due to fail-fast - still 1 commit
    expect(await commitCount(repoC)).toBe(1)
  })

  // -------------------------------------------------------
  // 5. --only filter
  // -------------------------------------------------------
  it('--only filters to specified repos', async () => {
    const repoA = await createTempDir()
    const repoB = await createTempDir()
    const repoC = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoA)
    await initRepo(repoB)
    await initRepo(repoC)

    // All dirty + staged
    for (const [repo, name] of [[repoA, 'a'], [repoB, 'b'], [repoC, 'c']] as const) {
      await writeFile(join(repo, `${name}.txt`), 'data')
      await exec('git', ['add', `${name}.txt`], { cwd: repo })
    }

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'A', path: repoA },
        { name: 'B', path: repoB },
        { name: 'C', path: repoC },
      ],
      defaults: { addStrategy: 'staged' },
    })

    const code = await commitCommand({
      message: 'only test',
      config: configPath,
      only: 'A,B',
    })

    expect(code).toBe(0)

    // A and B committed
    expect(await commitCount(repoA)).toBe(2)
    expect(await commitCount(repoB)).toBe(2)

    // C excluded by --only filter
    expect(await commitCount(repoC)).toBe(1)
  })

  // -------------------------------------------------------
  // 6. Detached HEAD + skip policy (default)
  // -------------------------------------------------------
  it('skips repo in detached HEAD state (default skip policy)', async () => {
    const repo = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repo)

    // Get current SHA and detach HEAD
    const { stdout: sha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: repo })
    await exec('git', ['checkout', sha.trim()], { cwd: repo })

    // Make dirty
    await writeFile(join(repo, 'file.txt'), 'detached')
    await exec('git', ['add', 'file.txt'], { cwd: repo })

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'R', path: repo }],
      defaults: {
        addStrategy: 'staged',
        detachedHeadPolicy: 'skip',
      },
    })

    const code = await commitCommand({
      message: 'detached test',
      config: configPath,
    })

    // Should succeed (skipped, not failed)
    expect(code).toBe(0)

    // No new commits - still just the init
    expect(await commitCount(repo)).toBe(1)
  })

  // -------------------------------------------------------
  // 7. No config file - error message
  // -------------------------------------------------------
  it('missing config file returns ConfigError exit code', async () => {
    const code = await commitCommand({
      message: 'test',
      config: '/nonexistent/path/submarine.json',
    })

    // commitCommand catches ConfigError and returns 1
    expect(code).toBe(1)
  })

  it('missing config file throws ConfigError directly', async () => {
    await expect(
      loadConfig('/nonexistent/path/submarine.json')
    ).rejects.toThrow(ConfigError)

    await expect(
      loadConfig('/nonexistent/path/submarine.json')
    ).rejects.toThrow(/not found/)
  })

  // -------------------------------------------------------
  // 8. Invalid config - validation errors
  // -------------------------------------------------------
  it('malformed JSON config produces error', async () => {
    const configDir = await createTempDir()
    const configPath = join(configDir, 'submarine.json')

    // Write invalid JSON
    await writeFile(configPath, '{ invalid json !!!}')

    const code = await commitCommand({
      message: 'test',
      config: configPath,
    })

    expect(code).toBe(1)
  })

  it('invalid config schema throws ConfigError with details', async () => {
    const configDir = await createTempDir()
    const configPath = join(configDir, 'submarine.json')

    // Valid JSON but invalid schema (repos is empty array, needs min 1)
    await writeFile(configPath, JSON.stringify({ repos: [] }))

    await expect(loadConfig(configPath)).rejects.toThrow(ConfigError)
    await expect(loadConfig(configPath)).rejects.toThrow(/validation failed/i)
  })

  // -------------------------------------------------------
  // 9. End-to-end: parent + dirty submodule → both commit with SHA update
  // -------------------------------------------------------
  it('parent + dirty submodule → both commit with SHA update', async () => {
    const parent = await createTempDir()
    const submodule = await createTempDir()
    const configDir = await createTempDir()

    // Init parent and submodule repos
    await initRepo(parent)
    await initRepo(submodule)

    // Add submodule to parent
    await exec('git', ['submodule', 'add', submodule, 'lib'], { cwd: parent })
    await exec('git', ['commit', '-m', 'add submodule'], { cwd: parent })

    // Make submodule dirty
    await writeFile(join(parent, 'lib', 'lib.txt'), 'submodule code')
    await exec('git', ['add', 'lib.txt'], { cwd: join(parent, 'lib') })

    // Make parent dirty (separate from submodule)
    await writeFile(join(parent, 'parent.txt'), 'parent code')
    await exec('git', ['add', 'parent.txt'], { cwd: parent })

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'parent', path: parent }],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
      },
    })

    const code = await commitCommand({
      message: 'submodule integration test',
      config: configPath,
    })

    expect(code).toBe(0)

    // Both should have new commits
    expect(await commitCount(parent)).toBeGreaterThanOrEqual(3) // init + add-submodule + our commit
    expect(await commitCount(join(parent, 'lib'))).toBe(2) // submodule init + our commit

    expect(await lastCommitMsg(parent)).toBe('submodule integration test')
    expect(await lastCommitMsg(join(parent, 'lib'))).toBe('submodule integration test')
  })

  // -------------------------------------------------------
  // 10. Clean submodule → skipped
  // -------------------------------------------------------
  it('clean submodule → skipped', async () => {
    const parent = await createTempDir()
    const submodule = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(parent)
    await initRepo(submodule)

    await exec('git', ['submodule', 'add', submodule, 'lib'], { cwd: parent })
    await exec('git', ['commit', '-m', 'add submodule'], { cwd: parent })

    // Parent is dirty, submodule is clean
    await writeFile(join(parent, 'parent.txt'), 'parent code')
    await exec('git', ['add', 'parent.txt'], { cwd: parent })

    const subCommitsBefore = await commitCount(join(parent, 'lib'))

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'parent', path: parent }],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
      },
    })

    const code = await commitCommand({
      message: 'parent only test',
      config: configPath,
    })

    expect(code).toBe(0)

    // Parent committed
    expect(await lastCommitMsg(parent)).toBe('parent only test')

    // Submodule not committed (clean, skipped)
    expect(await commitCount(join(parent, 'lib'))).toBe(subCommitsBefore)
  })

  // -------------------------------------------------------
  // 11. Detached HEAD submodule → commits anyway
  // -------------------------------------------------------
  it('detached HEAD submodule → commits with commit policy', async () => {
    const parent = await createTempDir()
    const submodule = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(parent)
    await initRepo(submodule)

    await exec('git', ['submodule', 'add', submodule, 'lib'], { cwd: parent })
    await exec('git', ['commit', '-m', 'add submodule'], { cwd: parent })

    // Detach submodule HEAD
    const { stdout: sha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: join(parent, 'lib') })
    await exec('git', ['checkout', sha.trim()], { cwd: join(parent, 'lib') })

    // Make submodule dirty
    await writeFile(join(parent, 'lib', 'lib.txt'), 'detached code')
    await exec('git', ['add', 'lib.txt'], { cwd: join(parent, 'lib') })

    // Make parent dirty
    await writeFile(join(parent, 'parent.txt'), 'parent code')
    await exec('git', ['add', 'parent.txt'], { cwd: parent })

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'parent', path: parent }],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
        detachedHeadPolicy: 'commit', // Allow commits in detached HEAD
      },
    })

    const code = await commitCommand({
      message: 'detached submodule test',
      config: configPath,
    })

    expect(code).toBe(0)

    // Both committed despite detached HEAD
    expect(await lastCommitMsg(parent)).toBe('detached submodule test')
    expect(await lastCommitMsg(join(parent, 'lib'))).toBe('detached submodule test')
  })

  // -------------------------------------------------------
  // 12. Flag off → submodule not discovered
  // -------------------------------------------------------
  it('flag off → submodule not discovered', async () => {
    const parent = await createTempDir()
    const submodule = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(parent)
    await initRepo(submodule)

    await exec('git', ['submodule', 'add', submodule, 'lib'], { cwd: parent })
    await exec('git', ['commit', '-m', 'add submodule'], { cwd: parent })

    // Make both dirty
    await writeFile(join(parent, 'lib', 'lib.txt'), 'submodule code')
    await exec('git', ['add', 'lib.txt'], { cwd: join(parent, 'lib') })

    await writeFile(join(parent, 'parent.txt'), 'parent code')
    await exec('git', ['add', 'parent.txt'], { cwd: parent })

    const subCommitsBefore = await commitCount(join(parent, 'lib'))

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'parent', path: parent }],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: false, // Disabled
      },
    })

    const code = await commitCommand({
      message: 'no auto-detect test',
      config: configPath,
    })

    expect(code).toBe(0)

    // Parent committed
    expect(await lastCommitMsg(parent)).toBe('no auto-detect test')

    // Submodule NOT discovered or committed
    expect(await commitCount(join(parent, 'lib'))).toBe(subCommitsBefore)
  })

  it('shared submodule: dirty in one parent updates sibling parent ref', async () => {
    const repoB = await createTempDir()
    const repoC = await createTempDir()
    const subD = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoB)
    await initRepo(repoC)
    await initRepo(subD)

    await exec('git', ['submodule', 'add', subD, 'd'], { cwd: repoB })
    await exec('git', ['commit', '-m', 'add d'], { cwd: repoB })

    await exec('git', ['submodule', 'add', subD, 'd'], { cwd: repoC })
    await exec('git', ['commit', '-m', 'add d'], { cwd: repoC })

    // C's submodule D is dirty; B's submodule D is clean.
    await writeFile(join(repoC, 'd', 'd.txt'), 'update from C')
    await exec('git', ['add', 'd.txt'], { cwd: join(repoC, 'd') })

    await writeFile(join(repoB, 'b.txt'), 'parent B change')
    await exec('git', ['add', 'b.txt'], { cwd: repoB })

    await writeFile(join(repoC, 'c.txt'), 'parent C change')
    await exec('git', ['add', 'c.txt'], { cwd: repoC })

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'Repo B', path: repoB },
        { name: 'Repo C', path: repoC },
      ],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
      },
    })

    const code = await commitCommand({
      message: 'shared submodule scenario',
      config: configPath,
    })

    expect(code).toBe(0)

    const { stdout: cSubSha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: join(repoC, 'd') })
    const { stdout: bGitlink } = await exec('git', ['rev-parse', 'HEAD:d'], { cwd: repoB })
    const { stdout: cGitlink } = await exec('git', ['rev-parse', 'HEAD:d'], { cwd: repoC })

    expect(bGitlink.trim()).toBe(cSubSha.trim())
    expect(cGitlink.trim()).toBe(cSubSha.trim())

    // Clean sibling submodule is synced to the new commit.
    expect(await commitCount(join(repoB, 'd'))).toBe(2)
    expect(await commitCount(join(repoC, 'd'))).toBe(2)
  }, 15000)

  it('multiple shared submodules: updates propagate across parents before parent commits', async () => {
    const repoB = await createTempDir()
    const repoC = await createTempDir()
    const subD = await createTempDir()
    const subE = await createTempDir()
    const subF = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(repoB)
    await initRepo(repoC)
    await initRepo(subD)
    await initRepo(subE)
    await initRepo(subF)

    await exec('git', ['submodule', 'add', subD, 'd'], { cwd: repoB })
    await exec('git', ['submodule', 'add', subE, 'e'], { cwd: repoB })
    await exec('git', ['submodule', 'add', subF, 'f'], { cwd: repoB })
    await exec('git', ['commit', '-m', 'add d/e/f'], { cwd: repoB })

    await exec('git', ['submodule', 'add', subD, 'd'], { cwd: repoC })
    await exec('git', ['submodule', 'add', subE, 'e'], { cwd: repoC })
    await exec('git', ['commit', '-m', 'add d/e'], { cwd: repoC })

    // Repo B: E + F dirty, D clean.
    await writeFile(join(repoB, 'e', 'e.txt'), 'update from B/e')
    await exec('git', ['add', 'e.txt'], { cwd: join(repoB, 'e') })
    await writeFile(join(repoB, 'f', 'f.txt'), 'update from B/f')
    await exec('git', ['add', 'f.txt'], { cwd: join(repoB, 'f') })
    await writeFile(join(repoB, 'b.txt'), 'parent B change')
    await exec('git', ['add', 'b.txt'], { cwd: repoB })

    // Repo C: D dirty, E clean.
    await writeFile(join(repoC, 'd', 'd.txt'), 'update from C/d')
    await exec('git', ['add', 'd.txt'], { cwd: join(repoC, 'd') })
    await writeFile(join(repoC, 'c.txt'), 'parent C change')
    await exec('git', ['add', 'c.txt'], { cwd: repoC })

    const configPath = await writeConfig(configDir, {
      repos: [
        { name: 'Repo B', path: repoB },
        { name: 'Repo C', path: repoC },
      ],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
      },
    })

    const code = await commitCommand({
      message: 'multi submodule scenario',
      config: configPath,
    })

    expect(code).toBe(0)

    const { stdout: bESha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: join(repoB, 'e') })
    const { stdout: cDSha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: join(repoC, 'd') })
    const { stdout: bDGitlink } = await exec('git', ['rev-parse', 'HEAD:d'], { cwd: repoB })
    const { stdout: cEGitlink } = await exec('git', ['rev-parse', 'HEAD:e'], { cwd: repoC })

    expect(bDGitlink.trim()).toBe(cDSha.trim())
    expect(cEGitlink.trim()).toBe(bESha.trim())

    // Dirty submodules committed.
    expect(await commitCount(join(repoB, 'e'))).toBe(2)
    expect(await commitCount(join(repoB, 'f'))).toBe(2)
    expect(await commitCount(join(repoC, 'd'))).toBe(2)
    // Clean shared submodules also advance via sync.
    expect(await commitCount(join(repoB, 'd'))).toBe(2)
    expect(await commitCount(join(repoC, 'e'))).toBe(2)
  }, 20000)

  it('detached HEAD submodule + skip policy -> skips submodule and parent', async () => {
    const parent = await createTempDir()
    const submodule = await createTempDir()
    const configDir = await createTempDir()

    await initRepo(parent)
    await initRepo(submodule)

    await exec('git', ['submodule', 'add', submodule, 'lib'], { cwd: parent })
    await exec('git', ['commit', '-m', 'add submodule'], { cwd: parent })

    // Detach submodule HEAD and make it dirty
    const { stdout: sha } = await exec('git', ['rev-parse', 'HEAD'], { cwd: join(parent, 'lib') })
    await exec('git', ['checkout', sha.trim()], { cwd: join(parent, 'lib') })
    await writeFile(join(parent, 'lib', 'lib.txt'), 'detached code')
    await exec('git', ['add', 'lib.txt'], { cwd: join(parent, 'lib') })

    // Parent is also dirty
    await writeFile(join(parent, 'parent.txt'), 'parent code')
    await exec('git', ['add', 'parent.txt'], { cwd: parent })

    const parentCommitsBefore = await commitCount(parent)
    const subCommitsBefore = await commitCount(join(parent, 'lib'))

    const configPath = await writeConfig(configDir, {
      repos: [{ name: 'parent', path: parent }],
      defaults: {
        addStrategy: 'staged',
        autoDetectSubmodules: true,
        detachedHeadPolicy: 'skip',
      },
    })

    const code = await commitCommand({
      message: 'detached submodule skip test',
      config: configPath,
    })

    expect(code).toBe(0)
    expect(await commitCount(parent)).toBe(parentCommitsBefore)
    expect(await commitCount(join(parent, 'lib'))).toBe(subCommitsBefore)
  })
})
