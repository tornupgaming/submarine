# Submarine - Multi-Repo Commit Orchestrator

**Product Specification v1.0**

---

## Overview

A command-line tool for orchestrating git commits across multiple repositories with dependency-aware ordering. Handles repos with shared dependencies, committing in topologically sorted order to ensure dependent repos commit after their dependencies.

---

## Requirements Analysis

### 1. Functional Requirements

| ID | Requirement | Notes |
|----|-------------|-------|
| F1 | Read a configuration file from the current working directory | Config format: JSON |
| F2 | Accept a commit message as a CLI argument | Single message for all commits |
| F3 | Discover all dependencies specified in configuration | Manual dependency declaration in config |
| F4 | Build a dependency graph across all configured repos | Cross-repo dependency tracking |
| F5 | Topologically sort the dependency graph to determine commit order | Leaves first, roots last |
| F6 | For each repo (in order): `git add && git commit` | Handle the repo's working directory |
| F7 | Apply the user-provided commit message to each commit | Consistent messaging |
| F8 | Skip repos with no changes | Don't create empty commits |
| F9 | Support dry-run mode | Show what would happen without executing |

### 2. Non-Functional Requirements

| ID | Requirement | Notes |
|----|-------------|-------|
| NF1 | **UX**: Clear progress output per repo | Terminal feedback |
| NF2 | **UX**: Dry-run mode mandatory | Preview before commit |
| NF3 | **Performance**: Handle 10-50 repos efficiently | Sequential execution acceptable |
| NF4 | **Reliability**: Fail-fast or continue-on-error modes | User-configurable |
| NF5 | **Security**: Use existing git credentials | No auth handling |
| NF6 | **Portability**: Windows, Linux, macOS | Cross-platform paths |

### 3. Implicit Requirements

| ID | Requirement | Why It's Needed |
|----|-------------|-----------------|
| I1 | Only commit repos with actual changes | Empty commits fail |
| I2 | Shared dependency deduplication | Commit once, reference many times |
| I3 | Cycle detection in dependency graph | Prevent infinite loops |
| I4 | Config validation before execution | Fail fast |
| I5 | Validate paths are git repos | Prevent runtime errors |
| I6 | Check working tree is committable | No merge conflicts, rebase in progress |
| I7 | Branch awareness | Know which branch we're on |
| I8 | Detached HEAD handling | Common in submodule workflows |

### 4. Out of Scope

| ID | Exclusion | Rationale |
|----|-----------|-----------|
| O1 | Creating or cloning repositories | Tool assumes repos exist locally |
| O2 | Branch management (create, switch, merge) | Commits to current branch |
| O3 | Pull request creation | CLI commit tool, not workflow tool |
| O4 | Conflict resolution | Abort and tell user |
| O5 | Modifying file contents | Not a code generation tool |
| O6 | Push orchestration | Deferred to v2 |
| O7 | GUI | CLI only |

### 5. Edge Cases and Error Scenarios

| ID | Scenario | Expected Handling |
|----|----------|-------------------|
| E1 | No changes in any repo | Exit cleanly with message |
| E2 | Changes in dependency but not parent | Commit dependency only |
| E3 | Changes in parent but not dependency | Commit parent directly |
| E4 | Config references non-existent repo | Fail fast at validation |
| E5 | Detached HEAD state | Policy-driven: skip/error/commit |
| E6 | Nested dependencies | Support via topological sort |
| E7 | Circular dependencies | Detect and abort with clear error |
| E8 | Config file malformed or missing | Clear error, exit code 1 |
| E9 | Repo in middle of rebase/merge | Detect and abort for that repo |
| E10 | Wrong branch | Skip with warning |

### 6. Key Design Decisions

#### What gets staged?
**Decision:** Three strategies - `tracked` (git add -u, default), `all` (git add -A), `staged` (commit what's already staged)

**Rationale:** `git add -u` is safe and covers 90% of use cases without accidentally committing untracked files.

#### Detached HEAD handling?
**Decision:** Policy-driven with three modes - `skip` (default, log warning), `error` (halt), `commit` (allow)

**Rationale:** Detached HEAD is common but risky. Let user choose behavior.

#### Same commit message for all repos?
**Decision:** Yes, single message per run.

**Rationale:** Multi-repo commit implies single logical change.

#### Config format?
**Decision:** JSON with JSON Schema for IDE support

**Rationale:** Already in user's ecosystem, no parser dependency needed.

#### Recovery story?
**Decision:** No rollback. Commits are local, user can reset manually if needed.

**Rationale:** Rollback is complex and error-prone. Local commits are safe to undo manually.

---

## Technical Specification

### 1. Tech Stack

| Choice | Decision | Rationale |
|--------|----------|-----------|
| **Language** | TypeScript (strict mode) | Type safety, user's primary language |
| **Runtime** | Node.js v24+ | Already installed, cross-platform |
| **Build/Run** | `tsx` for dev, `tsc` for dist | Zero-config dev, compiled dist |
| **CLI framework** | None (hand-rolled) | Small tool, avoid dependency bloat |
| **Config format** | JSON with `$schema` | IDE autocomplete, no parser dep |
| **Config validation** | Zod | Excellent errors, single dependency |
| **Git interface** | Direct `child_process.execFile` | No wrapper libs, shell injection safe |
| **Test framework** | Vitest | User convention, TypeScript-native |
| **Package manager** | npm | Consistency with user's ecosystem |

**Production dependencies: 1 (zod)**

### 2. Architecture Overview

```
CLI Entry (cli.ts)
    ↓
Config Loader → Zod Validator → RepoConfig[]
    ↓
Repo Scanner → git status per repo
    ↓
Dependency Resolver → Topological Sort (Kahn's algorithm)
    ↓
Commit Planner → Dry-run report OR execution plan
    ↓
Commit Executor → sequential git add/commit per repo
    ↓
Report → stdout summary
```

**Data flow is strictly linear.** Each phase returns data to the next. Trivially testable.

**Core abstraction: `GitPort` interface** - All git operations injected for testing

```typescript
interface GitPort {
  status(repoPath: string): Promise<RepoStatus>
  branch(repoPath: string): Promise<BranchInfo>
  add(repoPath: string, strategy: AddStrategy): Promise<void>
  commit(repoPath: string, message: string): Promise<string> // returns SHA
}
```

### 3. File Structure

```
submarine/
  src/
    cli.ts              # Entry point, arg parsing
    commands/
      commit.ts         # Main commit orchestration
      status.ts         # Show repo status
      init.ts           # Generate default config
    config/
      schema.ts         # Zod schema + types
      loader.ts         # File I/O, validation
      claude.md         # System docs
    git/
      port.ts           # GitPort interface
      exec.ts           # Production impl (child_process)
      fake.ts           # Test fake
      claude.md         # System docs
    planner/
      scanner.ts        # Scan repos for dirty state
      resolver.ts       # Dependency resolution + topo sort
      planner.ts        # Build execution plan
      claude.md         # System docs
    executor/
      executor.ts       # Execute the plan
      claude.md         # System docs
    types.ts            # Shared types
  test/
    config.test.ts
    resolver.test.ts
    planner.test.ts
    executor.test.ts
    integration.test.ts
  submarine.json        # Example config
  submarine.schema.json # JSON Schema
  package.json
  tsconfig.json
  vitest.config.ts
```

### 4. Configuration Schema

File: `submarine.json` in working directory (or `--config` flag)

```json
{
  "$schema": "./node_modules/submarine/submarine.schema.json",
  "repos": [
    {
      "name": "core-lib",
      "path": "C:/Users/terro/projects/core-lib",
      "dependsOn": [],
      "addStrategy": "tracked",
      "branch": "main",
      "enabled": true
    },
    {
      "name": "main-app",
      "path": "C:/Users/terro/projects/main-app",
      "dependsOn": ["core-lib"],
      "addStrategy": "tracked"
    }
  ],
  "defaults": {
    "addStrategy": "tracked",
    "commitMessage": null,
    "skipClean": true,
    "failFast": false,
    "detachedHeadPolicy": "skip"
  }
}
```

**Zod Schema:**

```typescript
const AddStrategy = z.enum(["all", "tracked", "staged"])
const DetachedHeadPolicy = z.enum(["skip", "error", "commit"])

const RepoConfig = z.object({
  name: z.string().optional(),
  path: z.string(),
  dependsOn: z.array(z.string()).default([]),
  addStrategy: AddStrategy.optional(),
  branch: z.string().optional(),
  enabled: z.boolean().default(true),
})

const Defaults = z.object({
  addStrategy: AddStrategy.default("tracked"),
  commitMessage: z.string().nullable().default(null),
  skipClean: z.boolean().default(true),
  failFast: z.boolean().default(false),
  detachedHeadPolicy: DetachedHeadPolicy.default("skip"),
})

const SubmarineConfig = z.object({
  repos: z.array(RepoConfig).min(1),
  defaults: Defaults.default({}),
})
```

### 5. Core Algorithms

#### Git Staging Policy

| Strategy | Git Command | Use Case |
|----------|-------------|----------|
| `"all"` | `git add -A` | All changes including untracked |
| `"tracked"` | `git add -u` | **Default.** Only tracked files |
| `"staged"` | (skip add) | Commit already-staged changes |

#### Dependency Resolution (Kahn's Algorithm)

```
Input: RepoConfig[] with dependsOn edges
Output: RepoConfig[] in topological order

1. Build adjacency list + in-degree map
2. Queue = all repos with in-degree 0
3. While queue not empty:
   a. Dequeue repo R
   b. Add R to result
   c. For each dependent of R:
      - Decrement in-degree
      - If in-degree == 0, enqueue
4. If result.length < input.length: CYCLE DETECTED
```

#### Detached HEAD Handling

| Policy | Behavior |
|--------|----------|
| `"skip"` (default) | Log warning, skip repo |
| `"error"` | Halt or report failure |
| `"commit"` | Allow commit on detached HEAD |

Detection: `git symbolic-ref HEAD` (exit code 1 when detached)

### 6. CLI Interface

**Binary:** `submarine` (or `sub` alias)

```bash
submarine commit [options]      # Main command
submarine status                # Show repo status
submarine init                  # Generate config
submarine validate              # Validate config
```

#### `submarine commit` flags

| Flag | Short | Default | Description |
|------|-------|---------|-------------|
| `--message` | `-m` | (prompt) | Commit message |
| `--dry-run` | `-n` | false | Preview without executing |
| `--config` | `-c` | `./submarine.json` | Config file path |
| `--fail-fast` | | config | Override failFast |
| `--only` | | (all) | Comma-separated repo names |
| `--exclude` | | (none) | Exclude repos |
| `--add-strategy` | | config | Override add strategy |
| `--verbose` | `-v` | false | Show git output |

#### Usage Examples

```bash
# Dry run
submarine commit -m "feat: shared types" --dry-run

# Commit specific repos
submarine commit -m "fix: sync" --only core-lib,main-app

# Status check
submarine status

# Generate config
submarine init
```

#### Output Format (dry-run)

```
submarine: dry run

  [1/3] core-lib (C:/Users/terro/projects/core-lib)
        branch: main
        strategy: tracked (git add -u)
        changes: 2 modified
        would commit: "feat: shared types"

  [2/3] main-app (C:/Users/terro/projects/main-app)
        branch: main (depends on: core-lib)
        strategy: tracked (git add -u)
        changes: 1 modified
        would commit: "feat: shared types"

  [3/3] legacy-app (C:/Users/terro/projects/legacy-app)
        branch: main
        changes: none -- SKIP

  summary: 2 would commit, 1 clean
```

#### Output Format (execution)

```
submarine: committing 2 repos

  [1/2] core-lib .............. OK  (a3f8c2d)
  [2/2] main-app .............. OK  (7b1e4f9)

  summary: 2 committed, 0 failed
  message: "feat: shared types"
```

### 7. Error Handling

**Two modes:**

| Mode | Behavior |
|------|----------|
| `failFast: true` | First error aborts run, no rollback |
| `failFast: false` | Continue through all, report at end |

**Error categories:**

| Error | Severity | Handling |
|-------|----------|----------|
| Config parse failure | Fatal | Always abort |
| Dependency cycle | Fatal | Always abort |
| Path not found | Per-repo | Skip or abort per failFast |
| Not a git repo | Per-repo | Skip or abort |
| Detached HEAD | Policy-driven | skip/error/commit |
| Wrong branch | Per-repo | Skip with warning |
| No changes | Info | Skip silently |
| git add/commit fails | Per-repo | Skip or abort |

**No rollback.** Commits are local, user can reset manually.

### 8. MVP Scope (v1.0)

**Ships:**
- `submarine commit` with all flags
- `submarine status`
- `submarine init`
- `submarine validate`
- Dry-run mode
- JSON config with Zod validation
- Topological ordering with cycle detection
- All add strategies
- Detached HEAD detection and policy
- Fail-fast and continue modes
- Full test suite

**Does NOT ship:**
- `submarine push` (v2)
- Watch mode
- Parallel execution
- Git hooks integration
- Interactive TUI
- Rollback command

### 9. Trade-offs

| Decision | Pros | Cons |
|----------|------|------|
| Node.js | No new toolchain, fast enough | Not single binary |
| Zero CLI framework | No deps, tiny footprint | Hand-write help text |
| JSON config | Schema support, no parser dep | More verbose |
| Sequential execution | Simple, deterministic | Slower for many repos |
| No rollback | Simpler, no partial-state bugs | Manual reset needed |
| `tracked` default | Safe, won't commit junk | Must add new files first |
| Single message | Matches logical change model | Can't describe per-repo nuance |

---

## Unresolved Questions

1. Binary distribution - npm global install vs local tsx execution?
2. Config location - CWD only or search upward?
3. Include `submarine push` in MVP or defer?
4. Package name availability on npm?
5. Pre-commit hooks - respect or bypass with `--no-verify` flag?
6. Should push be included in the commit command or separate?
7. Parallel execution for independent repos in v1 or v2?

---

## Success Criteria

**MVP is complete when:**
- Can commit across 10 repos in dependency order
- Dry-run shows accurate preview
- Config validation catches all malformed inputs
- Cycle detection prevents infinite loops
- Test coverage >80% (unit + integration)
- Works on Windows, Linux, macOS
- Documentation complete (README + CLI help)
