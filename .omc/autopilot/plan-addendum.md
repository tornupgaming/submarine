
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
