import type { RepoStatus, BranchInfo, AddStrategy, SubmoduleInfo } from '../types.js'

export interface GitPort {
  status(repoPath: string): Promise<RepoStatus>
  branch(repoPath: string): Promise<BranchInfo>
  add(repoPath: string, strategy: AddStrategy): Promise<void>
  commit(repoPath: string, message: string): Promise<string>
  listSubmodules(repoPath: string): Promise<SubmoduleInfo[]>
  addPaths(repoPath: string, paths: string[]): Promise<void>
  syncSubmoduleToSha(repoPath: string, sourceRepoPath: string, sha: string): Promise<void>
}
