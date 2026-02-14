import type { ResolvedRepo } from '../config/loader.js';
export declare class CycleError extends Error {
    cycle: string[];
    constructor(cycle: string[]);
}
/**
 * Topological sort using Kahn's algorithm.
 * Returns repos in dependency order (leaves first).
 * Throws CycleError if circular dependencies detected.
 */
export declare function topologicalSort(repos: ResolvedRepo[]): ResolvedRepo[];
