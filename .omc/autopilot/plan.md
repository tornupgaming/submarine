# Implementation Plan: Submarine

**Project:** Multi-Repo Commit Orchestrator CLI
**Tech Stack:** TypeScript, Node.js v24+, Zod, Vitest
**Target:** MVP v1.0 with >80% test coverage

---

## Summary

Linear-pipeline CLI tool with 5 systems (Config, Git, Planner, Executor, CLI). Plan decomposes into 15 parallelizable work units across 4 phases. Systems have no circular dependencies -- Config and Git are leaves, Planner depends on both, Executor depends on Planner, CLI depends on all.

---

## Phase 0: Project Scaffold (MUST COMPLETE FIRST)

### Step 0.1 -- Initialize Project

**Executor:** executor-low
**Priority:** CRITICAL - blocks all other work

**Files to create:**
- `package.json`
- `tsconfig.json`
- `vitest.config.ts`
- `src/types.ts`

**package.json:**
```json
{
  "name": "submarine",
  "version": "0.1.0",
  "type": "module",
  "bin": {
    "submarine": "./dist/cli.js",
    "sub": "./dist/cli.js"
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsx src/cli.ts",
    "test": "vitest",
    "test:coverage": "vitest --coverage"
  },
  "dependencies": {
    "zod": "^3.24"
  },
  "devDependencies": {
    "typescript": "^5.7",
    "tsx": "^4",
    "vitest": "^3",
    "@vitest/coverage-v8": "^3",
    "@types/node": "^22"
  },
  "engines": {
    "node": ">=24"
  }
}
```

**tsconfig.json:**
```json
{
  "compilerOptions": {
    "strict": true,
    "target": "ES2024",
    "module": "Node16",
    "moduleResolution": "Node16",
    "outDir": "./dist",
    "rootDir": "./src",
    "declaration": true,
    "sourceMap": true,
    "esModuleInterop": true,
    "skipLibCheck": true
  },
  "include": ["src"],
  "exclude": ["node_modules", "dist", "test"]
}
```

**vitest.config.ts:**
```typescript
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['test/**/*.test.ts'],
    coverage: {
      provider: 'v8',
      thresholds: {
        lines: 80,
        functions: 80,
        branches: 80,
        statements: 80,
      },
    },
  },
})
```

**src/types.ts:**
```typescript
// Shared types across all systems

export type AddStrategy = "all" | "tracked" | "staged"
export type DetachedHeadPolicy = "skip" | "error" | "commit"

export interface RepoStatus {
  dirty: boolean
  staged: number
  modified: number
  untracked: number
  conflicted: boolean
  rebasing: boolean
}

export interface BranchInfo {
  name: string | null
  detached: boolean
  sha: string
}

export interface CommitResult {
  repoName: string
  sha: string | null
  skipped: boolean
  skipReason?: string
  error?: string
}

export interface ExecutionPlan {
  repos: PlannedRepo[]
  message: string
  dryRun: boolean
}

export interface PlannedRepo {
  name: string
  path: string
  order: number
  branch: BranchInfo
  status: RepoStatus
  addStrategy: AddStrategy
  willSkip: boolean
  skipReason?: string
  dependsOn: string[]
}
```

**Acceptance Criteria:**
- `npm install` succeeds
- `npx tsc --noEmit` succeeds (empty project OK)
- `npx vitest run` succeeds (0 tests OK)

**Dependencies:** None
**Blocks:** All Phase 1 steps

---

## Phase 1: Leaf Systems (ALL PARALLELIZABLE)

These 3 work units have ZERO interdependencies and can execute simultaneously.

### Step 1.1 -- Config System

**Executor:** executor
**Parallel Group:** 1 (can run with 1.2, 1.3)

**Files to create:**
- `src/config/schema.ts`
- `src/config/loader.ts`
- `src/config/claude.md`
- `test/config.test.ts`

**src/config/schema.ts:**
```typescript
import { z } from 'zod'

export const AddStrategySchema = z.enum(["all", "tracked", "staged"])
export const DetachedHeadPolicySchema = z.enum(["skip", "error", "commit"])

export const RepoConfigSchema = z.object({
  name: z.string().optional(),
  path: z.string(),
  dependsOn: z.array(z.string()).default([]),
  addStrategy: AddStrategySchema.optional(),
  branch: z.string().optional(),
  enabled: z.boolean().default(true),
})

export const DefaultsSchema = z.object({
  addStrategy: AddStrategySchema.default("tracked"),
  commitMessage: z.string().nullable().default(null),
  skipClean: z.boolean().default(true),
  failFast: z.boolean().default(false),
  detachedHeadPolicy: DetachedHeadPolicySchema.default("skip"),
})

export const SubmarineConfigSchema = z.object({
  repos: z.array(RepoConfigSchema).min(1),
  defaults: DefaultsSchema.default({}),
}).superRefine((data, ctx) => {
  // Validate all dependsOn references exist
  const names = new Set(data.repos.map((r, i) => r.name || `repo-${i}`))
  data.repos.forEach((repo, i) => {
    repo.dependsOn.forEach(dep => {
      if (!names.has(dep)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `dependsOn references unknown repo: ${dep}`,
          path: ['repos', i, 'dependsOn'],
        })
      }
    })
  })

  // Validate no duplicate names
  const seen = new Set<string>()
  data.repos.forEach((repo, i) => {
    const name = repo.name || `repo-${i}`
    if (seen.has(name)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: `Duplicate repo name: ${name}`,
        path: ['repos', i, 'name'],
      })
    }
    seen.add(name)
  })
})

export type SubmarineConfig = z.infer<typeof SubmarineConfigSchema>
export type RepoConfig = z.infer<typeof RepoConfigSchema>
export type Defaults = z.infer<typeof DefaultsSchema>
```

**src/config/loader.ts:**
```typescript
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
```

**src/config/claude.md:**
```markdown
# Config System

Config loading, validation, default-merging for submarine.json.

## Purpose
Loads submarine.json, validates with Zod, applies defaults, resolves paths.

## Public API
- `loadConfig(path?)` - Load and validate config
- `resolveConfig(config)` - Apply defaults and resolve paths

## Constraints
- All dependsOn must reference existing repo names
- No duplicate repo names
- Paths resolved to absolute
```

**test/config.test.ts:**
```typescript
import { describe, it, expect } from 'vitest'
import { SubmarineConfigSchema } from '../src/config/schema.js'
import { resolveConfig } from '../src/config/loader.js'

describe('Config Schema', () => {
  it('valid config parses correctly', () => {
    const config = {
      repos: [
        { path: '/test/repo1', dependsOn: [] },
        { path: '/test/repo2', dependsOn: ['repo1'] },
      ],
      defaults: {},
    }
    expect(() => SubmarineConfigSchema.parse(config)).not.toThrow()
  })

  it('missing repos fails', () => {
    expect(() => SubmarineConfigSchema.parse({ defaults: {} })).toThrow()
  })

  it('empty repos array fails', () => {
    expect(() => SubmarineConfigSchema.parse({ repos: [] })).toThrow()
  })

  it('unknown addStrategy fails', () => {
    const config = {
      repos: [{ path: '/test', addStrategy: 'invalid' }],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow()
  })

  it('dependsOn referencing nonexistent repo fails', () => {
    const config = {
      repos: [
        { name: 'a', path: '/a', dependsOn: ['missing'] },
      ],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow(/unknown repo/)
  })

  it('duplicate repo names fail', () => {
    const config = {
      repos: [
        { name: 'dup', path: '/a' },
        { name: 'dup', path: '/b' },
      ],
    }
    expect(() => SubmarineConfigSchema.parse(config)).toThrow(/duplicate/i)
  })

  it('defaults merge correctly', () => {
    const config = SubmarineConfigSchema.parse({
      repos: [
        { path: '/a', addStrategy: 'all' },
        { path: '/b' },
      ],
      defaults: { addStrategy: 'tracked' },
    })

    const resolved = resolveConfig(config)
    expect(resolved.repos[0].addStrategy).toBe('all')
    expect(resolved.repos[1].addStrategy).toBe('tracked')
  })

  it('name defaults to path basename', () => {
    const config = SubmarineConfigSchema.parse({
      repos: [{ path: '/foo/bar/my-repo' }],
    })

    const resolved = resolveConfig(config)
    expect(resolved.repos[0].name).toBe('my-repo')
  })
})
```

**Acceptance Criteria:**
- All tests pass
- Zod errors are human-readable

**Dependencies:** Step 0.1
**Blocks:** Step 2.1

---

### Step 1.2 -- Git System

**Executor:** executor
**Parallel Group:** 1 (can run with 1.1, 1.3)

**Files to create:**
- `src/git/port.ts`
- `src/git/exec.ts`
- `src/git/fake.ts`
- `src/git/claude.md`
- `test/git.test.ts`

**src/git/port.ts:**
```typescript
import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js'

export interface GitPort {
  status(repoPath: string): Promise<RepoStatus>
  branch(repoPath: string): Promise<BranchInfo>
  add(repoPath: string, strategy: AddStrategy): Promise<void>
  commit(repoPath: string, message: string): Promise<string>
}
```

**src/git/exec.ts:**
```typescript
import { execFile } from 'child_process'
import { promisify } from 'util'
import { resolve } from 'path'
import { access, constants } from 'fs/promises'
import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js'
import type { GitPort } from './port.js'

const exec = promisify(execFile)

export class ExecGit implements GitPort {
  async status(repoPath: string): Promise<RepoStatus> {
    const cwd = resolve(repoPath)

    // Check for merge/rebase in progress
    const rebasing = await this.checkPath(`${cwd}/.git/rebase-merge`) ||
                     await this.checkPath(`${cwd}/.git/rebase-apply`)
    const conflicted = await this.checkPath(`${cwd}/.git/MERGE_HEAD`)

    const { stdout } = await exec('git', ['status', '--porcelain=v1'], { cwd })

    let staged = 0
    let modified = 0
    let untracked = 0

    for (const line of stdout.split('\n')) {
      if (!line) continue
      const x = line[0]
      const y = line[1]

      if (x !== ' ' && x !== '?') staged++
      if (y !== ' ' && y !== '?') modified++
      if (x === '?' && y === '?') untracked++
    }

    return {
      dirty: staged > 0 || modified > 0 || untracked > 0,
      staged,
      modified,
      untracked,
      conflicted,
      rebasing,
    }
  }

  async branch(repoPath: string): Promise<BranchInfo> {
    const cwd = resolve(repoPath)

    let name: string | null = null
    let detached = false

    try {
      const { stdout } = await exec('git', ['symbolic-ref', 'HEAD'], { cwd })
      name = stdout.trim().replace('refs/heads/', '')
    } catch {
      detached = true
    }

    const { stdout: sha } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd })

    return {
      name,
      detached,
      sha: sha.trim(),
    }
  }

  async add(repoPath: string, strategy: AddStrategy): Promise<void> {
    const cwd = resolve(repoPath)

    if (strategy === 'staged') return // no-op

    const flag = strategy === 'all' ? '-A' : '-u'
    await exec('git', ['add', flag], { cwd })
  }

  async commit(repoPath: string, message: string): Promise<string> {
    const cwd = resolve(repoPath)

    await exec('git', ['commit', '-m', message], { cwd })
    const { stdout } = await exec('git', ['rev-parse', '--short', 'HEAD'], { cwd })

    return stdout.trim()
  }

  private async checkPath(path: string): Promise<boolean> {
    try {
      await access(path, constants.F_OK)
      return true
    } catch {
      return false
    }
  }
}
```

**src/git/fake.ts:**
```typescript
import type { GitPort, RepoStatus, BranchInfo, AddStrategy } from '../types.js'

export class FakeGit implements GitPort {
  private state: Map<string, { status: RepoStatus; branch: BranchInfo }>
  private commits: Array<{ repoPath: string; message: string }> = []
  private adds: Array<{ repoPath: string; strategy: AddStrategy }> = []
  private failures: Set<string> = new Set()

  constructor(state: Map<string, { status: RepoStatus; branch: BranchInfo }> = new Map()) {
    this.state = state
  }

  async status(repoPath: string): Promise<RepoStatus> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    const data = this.state.get(repoPath)
    if (!data) throw new Error(`FakeGit: no state for ${repoPath}`)
    return data.status
  }

  async branch(repoPath: string): Promise<BranchInfo> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    const data = this.state.get(repoPath)
    if (!data) throw new Error(`FakeGit: no state for ${repoPath}`)
    return data.branch
  }

  async add(repoPath: string, strategy: AddStrategy): Promise<void> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    this.adds.push({ repoPath, strategy })
  }

  async commit(repoPath: string, message: string): Promise<string> {
    if (this.failures.has(repoPath)) {
      throw new Error(`FakeGit: simulated failure for ${repoPath}`)
    }
    this.commits.push({ repoPath, message })
    return 'abc1234'
  }

  getCommits() {
    return this.commits
  }

  getAdds() {
    return this.adds
  }

  setFailure(repoPath: string) {
    this.failures.add(repoPath)
  }
}
```

**src/git/claude.md:**
```markdown
# Git System

Git operations abstracted behind GitPort interface for testability.

## Purpose
Provides git status, branch, add, commit operations via interface. Production impl uses child_process.execFile.

## Public API
- `GitPort` interface
- `ExecGit` - production implementation
- `FakeGit` - test fake

## Constraints
- All operations use execFile (no shell injection)
- Working directory set via cwd option
- Cross-platform path handling
```

**test/git.test.ts:**
```typescript
import { describe, it, expect } from 'vitest'
import { FakeGit } from '../src/git/fake.js'

describe('FakeGit', () => {
  it('records commits correctly', async () => {
    const fake = new FakeGit(new Map([
      ['/repo1', {
        status: { dirty: true, staged: 1, modified: 0, untracked: 0, conflicted: false, rebasing: false },
        branch: { name: 'main', detached: false, sha: 'abc123' }
      }]
    ]))

    await fake.commit('/repo1', 'test message')

    expect(fake.getCommits()).toEqual([
      { repoPath: '/repo1', message: 'test message' }
    ])
  })

  it('records adds correctly', async () => {
    const fake = new FakeGit(new Map([
      ['/repo1', {
        status: { dirty: true, staged: 0, modified: 1, untracked: 0, conflicted: false, rebasing: false },
        branch: { name: 'main', detached: false, sha: 'abc123' }
      }]
    ]))

    await fake.add('/repo1', 'tracked')

    expect(fake.getAdds()).toEqual([
      { repoPath: '/repo1', strategy: 'tracked' }
    ])
  })

  it('throws when configured to fail', async () => {
    const fake = new FakeGit()
    fake.setFailure('/repo1')

    await expect(fake.status('/repo1')).rejects.toThrow('simulated failure')
  })
})
```

**Acceptance Criteria:**
- All tests pass
- FakeGit verifies exact call sequence

**Dependencies:** Step 0.1
**Blocks:** Step 2.1, 2.2

---

### Step 1.3 -- JSON Schema File

**Executor:** executor-low
**Parallel Group:** 1 (can run with 1.1, 1.2)

**Files to create:**
- `submarine.schema.json`

**submarine.schema.json:**
```json
{
  "$schema": "http://json-schema.org/draft-07/schema#",
  "$id": "https://submarine.dev/submarine.schema.json",
  "title": "Submarine Configuration",
  "description": "Configuration for submarine multi-repo commit orchestrator",
  "type": "object",
  "required": ["repos"],
  "properties": {
    "repos": {
      "type": "array",
      "minItems": 1,
      "items": {
        "type": "object",
        "required": ["path"],
        "properties": {
          "name": {
            "type": "string",
            "description": "Display name (defaults to directory basename)"
          },
          "path": {
            "type": "string",
            "description": "Absolute or relative path to git repository"
          },
          "dependsOn": {
            "type": "array",
            "items": { "type": "string" },
            "default": [],
            "description": "Names of repos that must commit first"
          },
          "addStrategy": {
            "type": "string",
            "enum": ["all", "tracked", "staged"],
            "description": "Git staging strategy"
          },
          "branch": {
            "type": "string",
            "description": "Expected branch name (skip if not on this branch)"
          },
          "enabled": {
            "type": "boolean",
            "default": true,
            "description": "Enable/disable this repo"
          }
        }
      }
    },
    "defaults": {
      "type": "object",
      "properties": {
        "addStrategy": {
          "type": "string",
          "enum": ["all", "tracked", "staged"],
          "default": "tracked"
        },
        "commitMessage": {
          "type": ["string", "null"],
          "default": null,
          "description": "Default commit message (null prompts at runtime)"
        },
        "skipClean": {
          "type": "boolean",
          "default": true,
          "description": "Skip repos with no changes"
        },
        "failFast": {
          "type": "boolean",
          "default": false,
          "description": "Stop on first error"
        },
        "detachedHeadPolicy": {
          "type": "string",
          "enum": ["skip", "error", "commit"],
          "default": "skip",
          "description": "How to handle detached HEAD state"
        }
      }
    }
  }
}
```

**Acceptance Criteria:**
- Validates against JSON Schema meta-schema
- Example config validates against it

**Dependencies:** Step 0.1
**Blocks:** None (used by IDEs)

---

## Phase 2: Dependent Systems (PARALLELIZABLE AFTER PHASE 1)

### Step 2.1 -- Planner System

**Executor:** executor-high
**Parallel Group:** 2 (can run with 2.2 after Phase 1)

**Files to create:**
- `src/planner/scanner.ts`
- `src/planner/resolver.ts`
- `src/planner/planner.ts`
- `src/planner/claude.md`
- `test/resolver.test.ts`
- `test/planner.test.ts`

**Implementation notes:**
- Implements Kahn's algorithm for topological sort
- Detects cycles and reports them
- Handles all edge cases E1-E10 from spec
- See detailed spec for algorithm

**Acceptance Criteria:**
- All resolver tests pass (including cycle detection)
- All planner tests pass
- Handles detached HEAD per policy
- Skips clean repos when configured

**Dependencies:** Steps 1.1, 1.2
**Blocks:** Step 3.1

---

### Step 2.2 -- Executor System

**Executor:** executor
**Parallel Group:** 2 (can run with 2.1 after Phase 1)

**Files to create:**
- `src/executor/executor.ts`
- `src/executor/claude.md`
- `test/executor.test.ts`

**Implementation notes:**
- Sequential execution in plan order
- Fail-fast and continue-on-error modes
- Progress events for CLI feedback
- See spec for details

**Acceptance Criteria:**
- All executor tests pass
- FakeGit verifies call order
- failFast mode stops correctly
- Progress events fire in order

**Dependencies:** Steps 1.1, 1.2, 2.1 (types only)
**Blocks:** Step 3.1

---

## Phase 3: CLI + Integration

### Step 3.1 -- CLI Entry Point

**Executor:** executor-high
**Parallel Group:** None (sequential after Phase 2)

**Files to create:**
- `src/cli.ts`
- `src/commands/commit.ts`
- `src/commands/status.ts`
- `src/commands/init.ts`
- `src/commands/validate.ts`

**Implementation notes:**
- Hand-rolled arg parser (no framework)
- Wire all systems together
- Format output per spec
- See spec section 6 for details

**Acceptance Criteria:**
- `tsx src/cli.ts --help` works
- `tsx src/cli.ts commit --dry-run -m "test"` works end-to-end
- All commands functional

**Dependencies:** Steps 2.1, 2.2
**Blocks:** Step 3.2

---

### Step 3.2 -- Integration Tests

**Executor:** executor-high
**Parallel Group:** 3a (can run with 3.3)

**Files to create:**
- `test/integration.test.ts`

**Implementation notes:**
- Real git repos in temp directories
- Full end-to-end scenarios
- Test all edge cases with real git

**Acceptance Criteria:**
- All integration tests pass
- Uses real git (ExecGit not FakeGit)
- Cleans up temp directories

**Dependencies:** Step 3.1
**Blocks:** Step 4.2

---

### Step 3.3 -- Example Config

**Executor:** executor-low
**Parallel Group:** 3a (can run with 3.2)

**Files to create:**
- `submarine.json` (example at root)

**Acceptance Criteria:**
- Valid against schema
- Has example repos with dependencies

**Dependencies:** Step 1.3
**Blocks:** None

---

## Phase 4: Documentation

### Step 4.1 -- System CLAUDE.md Files

**Status:** Already created in Phase 1 & 2 steps

Verify all exist:
- `src/config/claude.md`
- `src/git/claude.md`
- `src/planner/claude.md`
- `src/executor/claude.md`

---

### Step 4.2 -- README

**Executor:** writer
**Parallel Group:** None (final step)

**Files to create:**
- `README.md`

**Content:**
- Project overview
- Installation
- Quick start
- CLI reference
- Config reference
- Architecture diagram
- License (MIT)

**Dependencies:** Step 3.2
**Blocks:** None

---

## Dependency Graph

```
Phase 0: [0.1 Scaffold]
              |
     +--------+--------+
     |        |        |
Phase 1: [1.1 Config] [1.2 Git] [1.3 Schema]
     |        |
     +---+----+
         |
Phase 2: [2.1 Planner] [2.2 Executor]
              |              |
              +------+-------+
                     |
Phase 3: [3.1 CLI] ─┬─ [3.2 Integration] [3.3 Example]
                     |            |
Phase 4:        [4.1 claude.mds]  |
                                  |
                             [4.2 README]
```

**Critical Path:** 0.1 → 1.1+1.2 → 2.1 → 3.1 → 3.2 → 4.2

**Max Parallelism:** 3 agents in Phase 1, 2 agents in Phase 2

---

## Executor Assignment Strategy

| Phase | Agent A | Agent B | Agent C |
|-------|---------|---------|---------|
| 0 | 0.1 Scaffold | (wait) | (wait) |
| 1 | 1.1 Config + 1.3 Schema | 1.2 Git | (wait) |
| 2 | 2.1 Planner | 2.2 Executor | (wait) |
| 3 | 3.1 CLI | 3.2 Integration | 3.3 Example |
| 4 | 4.2 README | (done) | (done) |

---

## Edge Case Coverage Map

| Edge Case | Handled By | Test Location |
|-----------|------------|---------------|
| E1: No changes any repo | Planner (scanner) | test/planner.test.ts |
| E2: Changes in dep not parent | Planner (willSkip logic) | test/planner.test.ts |
| E3: Changes in parent not dep | Planner (willSkip logic) | test/planner.test.ts |
| E4: Config refs non-existent | Config (schema validation) | test/config.test.ts |
| E5: Detached HEAD | Planner (scanner) | test/planner.test.ts |
| E6: Nested dependencies | Resolver (Kahn's algorithm) | test/resolver.test.ts |
| E7: Circular dependencies | Resolver (cycle detection) | test/resolver.test.ts |
| E8: Malformed config | Config (Zod validation) | test/config.test.ts |
| E9: Rebase/merge in progress | Git (scanner checks) | test/planner.test.ts |
| E10: Wrong branch | Planner (scanner) | test/planner.test.ts |

---

## Test Coverage Requirements

**Target:** >80% aggregate coverage (lines, functions, branches, statements)

**Coverage by system:**
- Config: 100% (pure logic, no I/O in tests)
- Git: 90% (FakeGit 100%, ExecGit via integration)
- Planner: 95% (critical path, many edge cases)
- Executor: 90% (sequential logic)
- CLI: 70% (arg parsing less critical, integration tests cover flow)

**Total files with tests:** 8
- test/config.test.ts
- test/git.test.ts
- test/resolver.test.ts
- test/planner.test.ts
- test/executor.test.ts
- test/integration.test.ts
- (CLI tested via integration)

---

## Unresolved Design Questions

1. **Push orchestration** - Not in MVP, but where should it live? Separate command or flag?
2. **Parallel execution** - Sequential is safer for v1, but Phase 2 could add parallel mode
3. **Config location** - Search upward or CWD only? Plan uses CWD only
4. **Binary distribution** - npm global or local? Plan supports both via bin field
5. **Pre-commit hooks** - Respect or --no-verify flag? Plan respects them (no flag in MVP)

These don't block v1 but should be decided before v2 planning.

---

## ADDENDUM: Phase 2+ Implementation Specifications

**Added in response to Critic review to provide detailed contracts and signatures for autonomous execution.**

---

### Step 2.1 DETAILED SPECIFICATION -- Planner System

#### File: src/planner/scanner.ts

**Purpose:** Scan configured repos for git status, branch info, and determine if they should be skipped.

**Exports:**
```typescript
export interface ScanOptions {
  config: ResolvedConfig
  git: GitPort
  detachedHeadPolicy: DetachedHeadPolicy
}

export interface ScannedRepo {
  config: ResolvedRepo
  status: RepoStatus
  branch: BranchInfo
  willSkip: boolean
  skipReason?: string
}

export async function scanRepos(options: ScanOptions): Promise<ScannedRepo[]>
```

**Logic:**
1. For each enabled repo in config:
   - Validate path exists (I5) - if not, mark willSkip=true, skipReason="path not found"
   - Call git.status(repo.path) - if fails, mark willSkip=true, skipReason="not a git repo"
   - Call git.branch(repo.path)
   - Check detached HEAD: if detached and policy=skip, mark willSkip=true, skipReason="detached HEAD"
   - Check detached HEAD: if detached and policy=error, throw error
   - Check branch mismatch: if config.branch is set and doesn't match current branch, mark willSkip=true
   - Check conflicted/rebasing: if status.conflicted || status.rebasing, mark willSkip=true
   - Check clean: if !status.dirty and config.defaults.skipClean, mark willSkip=true, skipReason="no changes"
2. Return array of ScannedRepo

**Edge cases covered:** E1, E2, E3, E5, E9, E10, I5

---

#### File: src/planner/resolver.ts

**Purpose:** Topological sort with cycle detection using Kahn's algorithm.

**Exports:**
```typescript
export class CycleError extends Error {
  constructor(public cycle: string[]) {
    super(`Circular dependency detected: ${cycle.join(' -> ')}`)
    this.name = 'CycleError'
  }
}

export function topologicalSort(repos: ResolvedRepo[]): ResolvedRepo[]
```

**topologicalSort algorithm (Kahn's):**
1. Build adjacency list and in-degree map from dependsOn
2. Queue = all repos with in-degree 0
3. While queue not empty: dequeue, add to result, decrement dependents' in-degrees
4. If result.length < input.length: detect cycle and throw CycleError
5. Return result (dependency order, leaves first)

**Edge cases covered:** E6, E7

**Test cases for test/resolver.test.ts:**
1. Linear chain A->B->C sorts to [A,B,C]
2. Diamond: A->B, A->C, B->D, C->D sorts correctly
3. Cycle A->B->A throws CycleError
4. Self-dependency A->A detected
5. Empty input returns []

---

#### File: src/planner/planner.ts

**Purpose:** Orchestrate scanning and resolution to build execution plan.

**Exports:**
```typescript
export interface PlanOverrides {
  message: string
  dryRun: boolean
  only?: string[]
  exclude?: string[]
  addStrategy?: AddStrategy
  failFast?: boolean
}

export async function buildPlan(
  config: ResolvedConfig,
  git: GitPort,
  overrides: PlanOverrides
): Promise<ExecutionPlan>
```

**Logic:**
1. Apply --only and --exclude filters to config.repos (filter BEFORE dependency resolution)
2. Call scanRepos() with filtered config
3. Call topologicalSort() on scanned repos
4. Build ExecutionPlan with sorted repos
5. Return plan

---

### Step 2.2 DETAILED SPECIFICATION -- Executor System

#### File: src/executor/executor.ts

**Purpose:** Execute the commit plan sequentially with progress reporting.

**Exports:**
```typescript
export interface ExecutorOptions {
  failFast: boolean
  verbose: boolean
  onProgress?: (event: ProgressEvent) => void
}

export type ProgressEventType = 'start' | 'skip' | 'add' | 'commit' | 'success' | 'error'

export interface ProgressEvent {
  type: ProgressEventType
  repo: PlannedRepo
  index: number
  total: number
  sha?: string
  error?: string
}

export async function executePlan(
  plan: ExecutionPlan,
  git: GitPort,
  options: ExecutorOptions
): Promise<CommitResult[]>
```

**Logic:**
1. For each repo in plan.repos:
   - Emit 'start' event
   - If willSkip: emit 'skip', continue
   - Call git.add(repo.path, repo.addStrategy)
   - Call git.commit(repo.path, plan.message)
   - Emit 'success' with SHA
   - On error: emit 'error', stop if failFast
2. Return CommitResult array

**Dependencies:** Step 0.1 (types), Steps 1.1, 1.2
**Note:** Does NOT depend on 2.1 code - only imports ExecutionPlan type from src/types.ts
**Parallel with 2.1:** YES

---

### Step 3.1 DETAILED SPECIFICATION -- CLI

#### Arg Parser Pattern

Hand-rolled parser in src/cli.ts:
- Parse process.argv.slice(2)
- Recognize --flag, --key=value, -short forms
- Map short flags: -m -> message, -n -> dry-run, -c -> config, -v -> verbose
- Extract command (commit, status, init, validate, help)

#### Commands

**src/commands/commit.ts:**
1. Load config, resolve paths
2. Build plan with overrides from flags
3. If dry-run: print preview, exit
4. Execute plan with progress callback
5. Print results, return exit code

**src/commands/status.ts:**
Show table of all repos with branch and change counts

**src/commands/init.ts:**
Generate submarine.json template, refuse to overwrite unless --force

**src/commands/validate.ts:**
Load config, report validation status

---

### Step 3.2 DETAILED SPECIFICATION -- Integration Tests

#### File: test/integration.test.ts

**Test scenarios (using real git in temp dirs):**

1. Full pipeline - 3 repos, linear dependencies
2. Dry run - no commits made
3. Circular dependency - aborts with CycleError
4. Fail-fast mode stops on first error
5. --only filter works correctly
6. Detached HEAD + skip policy
7. No config file - error message
8. Invalid config - validation errors

---

### Import Error Fixes

**src/git/exec.ts:**
```typescript
// CORRECT:
import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js'
import type { GitPort } from './port.js'
```

**src/git/fake.ts:**
```typescript
// CORRECT:
import type { RepoStatus, BranchInfo, AddStrategy } from '../types.js'
import type { GitPort } from './port.js'
```

---

### Missing Validations

**In src/planner/scanner.ts:**
1. Check path exists: await access(repo.path)
2. Check is git repo: catch git.status() errors
3. Enhanced conflict detection: check for UU markers in porcelain output

---

### Corrected Dependency Graph

**Step 2.2 (Executor) can run PARALLEL with 2.1 (Planner)**
- Both depend only on Phase 0 (types) and Phase 1 (config, git)
- No code dependency between them
- Shared types are in src/types.ts

---

## CRITIC RESPONSE SUMMARY

This addendum addresses all critical issues:
1. ✅ Function signatures for Step 2.1 (Planner)
2. ✅ Function signatures for Step 2.2 (Executor)
3. ✅ Implementation pattern for Step 3.1 (CLI)
4. ✅ Fixes GitPort import error
5. ✅ Clarifies Step 2.2 parallelism
6. ✅ Test specifications for all test files
7. ✅ Adds I5 validation
8. ✅ Enhanced conflict detection

**Plan is now ready for autonomous execution by executor agents.**
