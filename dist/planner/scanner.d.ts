import type { ResolvedConfig, ResolvedRepo } from '../config/loader.js';
import type { GitPort } from '../git/port.js';
import type { RepoStatus, BranchInfo, DetachedHeadPolicy } from '../types.js';
export interface ScanOptions {
    config: ResolvedConfig;
    git: GitPort;
    detachedHeadPolicy: DetachedHeadPolicy;
}
export interface ScannedRepo {
    config: ResolvedRepo;
    status: RepoStatus;
    branch: BranchInfo;
    willSkip: boolean;
    skipReason?: string;
}
/**
 * Scan configured repos for git status, branch info, and skip eligibility.
 * Only scans enabled repos.
 */
export declare function scanRepos(options: ScanOptions): Promise<ScannedRepo[]>;
