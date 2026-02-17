Assume all repositories are in the project configuration.

## Starting Repo State

- Repo A: No changes
- Repo B: 1 Unstaged Change
    - Submodule Repo D (Detached Head): 2 Unstaged Changes
- Repo C: No changes

## Settings

"detachedHeadPolicy": "skip"

## Execution

- Repo A:
    - Skip
- Repo B:
    - Skip
- Repo C:
    - Skip