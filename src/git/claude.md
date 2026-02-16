# Git System

Git operations abstracted behind GitPort interface for testability.

## Purpose
Provides git status, branch, add, commit operations via interface. Production impl uses child_process.execFile.

## Public API
- `GitPort` interface
- `ExecGit` - production implementation
- `FakeGit` - test fake
- `listSubmodules(repoPath): Promise<SubmoduleInfo[]>` - List git submodules via `git submodule status`
- `addPaths(repoPath, paths): Promise<void>` - Stage specific paths with `git add --`

## Constraints
- All operations use execFile (no shell injection)
- Working directory set via cwd option
- Cross-platform path handling
