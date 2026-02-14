import { type SubmarineConfig, type RepoConfig } from './schema.js';
export declare class ConfigError extends Error {
    constructor(message: string);
}
export interface ResolvedConfig extends SubmarineConfig {
    repos: ResolvedRepo[];
}
export interface ResolvedRepo extends RepoConfig {
    name: string;
    path: string;
}
export declare function loadConfig(configPath?: string): Promise<SubmarineConfig>;
export declare function resolveConfig(config: SubmarineConfig): ResolvedConfig;
