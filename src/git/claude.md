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
