import type { RepoStatus, BranchInfo, AddStrategy, SubmoduleInfo } from '../types.js'
import type { GitPort } from './port.js'

export class FakeGit implements GitPort {
  private state: Map<string, { status: RepoStatus; branch: BranchInfo }>
  private commits: Array<{ repoPath: string; message: string }> = []
  private adds: Array<{ repoPath: string; strategy: AddStrategy }> = []
  private failures: Set<string> = new Set()
  private submodules: Map<string, SubmoduleInfo[]> = new Map()
  private addedPaths: Array<{ repoPath: string; paths: string[] }> = []
  private syncedSubmodules: Array<{ repoPath: string; sourceRepoPath: string; sha: string }> = []

  constructor(state: Map<string, { status: RepoStatus; branch: BranchInfo }> = new Map()) {
    this.state = state
  }

  async status(repoPath: string): Promise<RepoStatus> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    const data = this.state.get(repoPath)
    if (!data) throw new Error(`FakeGit: no state for ${repoPath}`)
    return data.status
  }

  async branch(repoPath: string): Promise<BranchInfo> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    const data = this.state.get(repoPath)
    if (!data) throw new Error(`FakeGit: no state for ${repoPath}`)
    return data.branch
  }

  async add(repoPath: string, strategy: AddStrategy): Promise<void> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    this.adds.push({ repoPath, strategy })
  }

  async commit(repoPath: string, message: string): Promise<string> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    this.commits.push({ repoPath, message })
    return 'abc1234'
  }

  getCommits() {
    return this.commits
  }

  getAdds() {
    return this.adds
  }

  setFailure(repoPath: string) {
    this.failures.add(repoPath)
  }

  async listSubmodules(repoPath: string): Promise<SubmoduleInfo[]> {
    return this.submodules.get(repoPath) ?? []
  }

  async addPaths(repoPath: string, paths: string[]): Promise<void> {
    if (this.failures.has(repoPath)) throw new Error(`FakeGit: simulated failure`)
    this.addedPaths.push({ repoPath, paths })
  }

  async syncSubmoduleToSha(repoPath: string, sourceRepoPath: string, sha: string): Promise<void> {
    if (this.failures.has(repoPath)) throw new Error(`FakeGit: simulated failure`)
    this.syncedSubmodules.push({ repoPath, sourceRepoPath, sha })
  }

  setSubmodules(repoPath: string, subs: SubmoduleInfo[]) {
    this.submodules.set(repoPath, subs)
  }

  getAddedPaths() {
    return this.addedPaths
  }

  getSyncedSubmodules() {
    return this.syncedSubmodules
  }
}
