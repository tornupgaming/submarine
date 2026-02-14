import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js';
import type { GitPort } from './port.js';
export declare class ExecGit implements GitPort {
    status(repoPath: string): Promise<RepoStatus>;
    branch(repoPath: string): Promise<BranchInfo>;
    add(repoPath: string, strategy: AddStrategy): Promise<void>;
    commit(repoPath: string, message: string): Promise<string>;
    private checkPath;
}
