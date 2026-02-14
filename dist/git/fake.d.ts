import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js';
import type { GitPort } from './port.js';
export declare class FakeGit implements GitPort {
    private state;
    private commits;
    private adds;
    private failures;
    constructor(state?: Map<string, {
        status: RepoStatus;
        branch: BranchInfo;
    }>);
    status(repoPath: string): Promise<RepoStatus>;
    branch(repoPath: string): Promise<BranchInfo>;
    add(repoPath: string, strategy: AddStrategy): Promise<void>;
    commit(repoPath: string, message: string): Promise<string>;
    getCommits(): {
        repoPath: string;
        message: string;
    }[];
    getAdds(): {
        repoPath: string;
        strategy: AddStrategy;
    }[];
    setFailure(repoPath: string): void;
}
