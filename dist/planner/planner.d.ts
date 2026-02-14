import type { ResolvedConfig } from '../config/loader.js';
import type { GitPort } from '../git/port.js';
import type { AddStrategy, ExecutionPlan } from '../types.js';
export interface PlanOverrides {
    message: string;
    dryRun: boolean;
    only?: string[];
    exclude?: string[];
    addStrategy?: AddStrategy;
    failFast?: boolean;
}
/**
 * Build an execution plan: filter repos, scan, sort, assemble.
 */
export declare function buildPlan(config: ResolvedConfig, git: GitPort, overrides: PlanOverrides): Promise<ExecutionPlan>;
