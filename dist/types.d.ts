export type AddStrategy = "all" | "tracked" | "staged";
export type DetachedHeadPolicy = "skip" | "error" | "commit";
export interface RepoStatus {
    dirty: boolean;
    staged: number;
    modified: number;
    untracked: number;
    conflicted: boolean;
    rebasing: boolean;
}
export interface BranchInfo {
    name: string | null;
    detached: boolean;
    sha: string;
}
export interface CommitResult {
    repoName: string;
    sha: string | null;
    skipped: boolean;
    skipReason?: string;
    error?: string;
}
export interface ExecutionPlan {
    repos: PlannedRepo[];
    message: string;
    dryRun: boolean;
}
export interface PlannedRepo {
    name: string;
    path: string;
    order: number;
    branch: BranchInfo;
    status: RepoStatus;
    addStrategy: AddStrategy;
    willSkip: boolean;
    skipReason?: string;
    dependsOn: string[];
}
