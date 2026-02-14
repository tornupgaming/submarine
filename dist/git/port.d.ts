import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js';
export interface GitPort {
    status(repoPath: string): Promise<RepoStatus>;
    branch(repoPath: string): Promise<BranchInfo>;
    add(repoPath: string, strategy: AddStrategy): Promise<void>;
    commit(repoPath: string, message: string): Promise<string>;
}
