import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolve } from 'path'
import { access, constants } from 'fs/promises'
import type { RepoStatus, BranchInfo, AddStrategy, SubmoduleInfo } from '../types.js'
import type { GitPort } from './port.js'

const exec = promisify(execFile)

export class ExecGit implements GitPort {
  async status(repoPath: string): Promise<RepoStatus> {
    const cwd = resolve(repoPath)

    // Check for merge/rebase in progress
    const rebasing = await this.checkPath(`${cwd}/.git/rebase-merge`) ||
                     await this.checkPath(`${cwd}/.git/rebase-apply`)
    const conflicted = await this.checkPath(`${cwd}/.git/MERGE_HEAD`)

    const { stdout } = await exec('git', ['status', '--porcelain=v1'], { cwd })

    let staged = 0
    let modified = 0
    let untracked = 0

    for (const line of stdout.split('\n')) {
      if (!line) continue
      const x = line[0]
      const y = line[1]

      if (x !== ' ' && x !== '?') staged++
      if (y !== ' ' && y !== '?') modified++
      if (x === '?' && y === '?') untracked++
    }

    return {
      dirty: staged > 0 || modified > 0 || untracked > 0,
      staged,
      modified,
      untracked,
      conflicted,
      rebasing,
    }
  }

  async branch(repoPath: string): Promise<BranchInfo> {
    const cwd = resolve(repoPath)

    let name: string | null = null
    let detached = false

    try {
      const { stdout } = await exec('git', ['symbolic-ref', 'HEAD'], { cwd })
      name = stdout.trim().replace('refs/heads/', '')
    } catch {
      detached = true
    }

    const { stdout: sha } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd })

    return {
      name,
      detached,
      sha: sha.trim(),
    }
  }

  async add(repoPath: string, strategy: AddStrategy): Promise<void> {
    const cwd = resolve(repoPath)

    if (strategy === 'staged') return // no-op

    const flag = strategy === 'all' ? '-A' : '-u'
    await exec('git', ['add', flag], { cwd })
  }

  async commit(repoPath: string, message: string): Promise<string> {
    const cwd = resolve(repoPath)

    await exec('git', ['commit', '-m', message], { cwd })
    const { stdout } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd })

    return stdout.trim()
  }

  async listSubmodules(repoPath: string): Promise<SubmoduleInfo[]> {
    const cwd = resolve(repoPath)
    try {
      const { stdout } = await exec('git', ['submodule', 'status'], { cwd })
      if (!stdout.trim()) return []

      return stdout.trim().split('\n').map(line => {
        const marker = line[0]     // ' ', '+', '-', 'U'
        const rest = line.slice(1).trim()
        const parts = rest.split(/\s+/)
        return {
          name: parts[1],
          path: parts[1],
          sha: parts[0],
          dirty: marker === '+',
        }
      }).filter(s => s.sha && s.path)
    } catch {
      return []  // graceful degradation
    }
  }

  async addPaths(repoPath: string, paths: string[]): Promise<void> {
    const cwd = resolve(repoPath)
    await exec('git', ['add', '--', ...paths], { cwd })
  }

  async syncSubmoduleToSha(repoPath: string, sourceRepoPath: string, sha: string): Promise<void> {
    const cwd = resolve(repoPath)
    const source = resolve(sourceRepoPath)
    await exec('git', ['fetch', source], { cwd })
    await exec('git', ['checkout', '--detach', sha], { cwd })
  }

  private async checkPath(path: string): Promise<boolean> {
    try {
      await access(path, constants.F_OK)
      return true
    } catch {
      return false
    }
  }
}
