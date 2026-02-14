import type { ExecutionPlan, PlannedRepo, CommitResult } from '../types.js';
import type { GitPort } from '../git/port.js';
export interface ExecutorOptions {
    failFast: boolean;
    verbose: boolean;
    onProgress?: (event: ProgressEvent) => void;
}
export type ProgressEventType = 'start' | 'skip' | 'add' | 'commit' | 'success' | 'error';
export interface ProgressEvent {
    type: ProgressEventType;
    repo: PlannedRepo;
    index: number;
    total: number;
    sha?: string;
    error?: string;
}
export declare function executePlan(plan: ExecutionPlan, git: GitPort, options: ExecutorOptions): Promise<CommitResult[]>;
