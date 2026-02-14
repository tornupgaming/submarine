import { loadConfig, resolveConfig, ConfigError } from '../config/loader.js';
export async function validateCommand(flags) {
    const configPath = typeof flags.config === 'string' ? flags.config : undefined;
    try {
        const raw = await loadConfig(configPath);
        const config = resolveConfig(raw);
        console.log('[ok] Config is valid');
        console.log(`     Repos: ${config.repos.length}`);
        for (const repo of config.repos) {
            const deps = repo.dependsOn.length > 0
                ? ` (depends on: ${repo.dependsOn.join(', ')})`
                : '';
            console.log(`     - ${repo.name}: ${repo.path}${deps}`);
        }
        console.log(`     Add strategy: ${config.defaults.addStrategy}`);
        console.log(`     Fail fast: ${config.defaults.failFast}`);
        console.log(`     Skip clean: ${config.defaults.skipClean}`);
        console.log(`     Detached HEAD: ${config.defaults.detachedHeadPolicy}`);
        return 0;
    }
    catch (err) {
        if (err instanceof ConfigError) {
            console.error(`[error] ${err.message}`);
            return 1;
        }
        console.error(`[error] ${err instanceof Error ? err.message : err}`);
        return 1;
    }
}
//# sourceMappingURL=validate.js.map