import { readFile } from 'fs/promises';
import { resolve, basename } from 'path';
import { SubmarineConfigSchema } from './schema.js';
export class ConfigError extends Error {
    constructor(message) {
        super(message);
        this.name = 'ConfigError';
    }
}
export async function loadConfig(configPath) {
    const path = configPath || resolve(process.cwd(), 'submarine.json');
    try {
        const content = await readFile(path, 'utf-8');
        const json = JSON.parse(content);
        const result = SubmarineConfigSchema.safeParse(json);
        if (!result.success) {
            const errors = result.error.errors.map(e => `  ${e.path.join('.')}: ${e.message}`).join('\n');
            throw new ConfigError(`Config validation failed:\n${errors}`);
        }
        return result.data;
    }
    catch (error) {
        if (error instanceof ConfigError)
            throw error;
        if (error.code === 'ENOENT') {
            throw new ConfigError(`Config file not found: ${path}`);
        }
        if (error instanceof SyntaxError) {
            throw new ConfigError(`Invalid JSON in config file: ${error.message}`);
        }
        throw error;
    }
}
export function resolveConfig(config) {
    const repos = config.repos.map((repo, i) => {
        const name = repo.name || basename(repo.path);
        const path = resolve(repo.path);
        const addStrategy = repo.addStrategy || config.defaults.addStrategy;
        return {
            ...repo,
            name,
            path,
            addStrategy,
        };
    });
    return {
        ...config,
        repos,
    };
}
//# sourceMappingURL=loader.js.map