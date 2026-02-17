import { readFile } from 'fs/promises'
import { resolve, basename } from 'path'
import { SubmarineConfigSchema, type SubmarineConfig, type RepoConfig } from './schema.js'

export class ConfigError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ConfigError'
  }
}

export interface ResolvedConfig extends SubmarineConfig {
  repos: ResolvedRepo[]
}

export interface ResolvedRepo extends RepoConfig {
  name: string // guaranteed non-optional
  path: string // absolute path
  _isSubmodule?: boolean
  _parentRepoName?: string
  _submodulePath?: string
  _submoduleKey?: string
}

export async function loadConfig(configPath?: string): Promise<SubmarineConfig> {
  const path = configPath || resolve(process.cwd(), 'submarine.json')

  try {
    const content = await readFile(path, 'utf-8')
    const json = JSON.parse(content)
    const result = SubmarineConfigSchema.safeParse(json)

    if (!result.success) {
      const errors = result.error.errors.map(e => `  ${e.path.join('.')}: ${e.message}`).join('\n')
      throw new ConfigError(`Config validation failed:\n${errors}`)
    }

    return result.data
  } catch (error) {
    if (error instanceof ConfigError) throw error
    if ((error as any).code === 'ENOENT') {
      throw new ConfigError(`Config file not found: ${path}`)
    }
    if (error instanceof SyntaxError) {
      throw new ConfigError(`Invalid JSON in config file: ${error.message}`)
    }
    throw error
  }
}

export function resolveConfig(config: SubmarineConfig): ResolvedConfig {
  const repos = config.repos.map((repo, i) => {
    const name = repo.name || basename(repo.path)
    const path = resolve(repo.path)
    const addStrategy = repo.addStrategy || config.defaults.addStrategy

    return {
      ...repo,
      name,
      path,
      addStrategy,
    }
  })

  return {
    ...config,
    repos,
  }
}
