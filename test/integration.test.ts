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

  // Track all temp dirs for cleanup
  async function createTempDir(): Promise<string> {
    const dir = await makeTempDir()
    tempDirs.push(dir)
    return dir
  }

  beforeEach(() => {
    tempDirs = []
  })

  afterEach(async () => {
    for (const dir of tempDirs) {
      await rm(dir, { recursive: true, force: true })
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
})
