# Planner System

Scans repos, resolves dependency order, builds execution plan.

## Purpose
Orchestrates pre-commit analysis: git status scanning, topological sorting of dependencies, and assembly of the execution plan.

## Public API
- `scanRepos(options)` - Scan repos for status/branch, apply skip logic
- `topologicalSort(repos)` - Kahn's algorithm with cycle detection
- `buildPlan(config, git, overrides)` - Full orchestration: filter, scan, sort, assemble
- `discoverSubmodules(config, git)` - Auto-detect submodules and inject into config (internal)

## Constraints
- Filters (--only/--exclude) applied BEFORE scanning
- Dependency order: leaves first (Kahn's algorithm)
- CycleError thrown for circular dependencies
- 7-step skip logic: path exists, git repo, detached HEAD, branch mismatch, conflicted/rebasing, clean
