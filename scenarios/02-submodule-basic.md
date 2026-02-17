Assume all repositories are in the project configuration.

## Starting Repo State

- Repo A: No changes
- Repo B: 1 Unstaged Change
    - Submodule Repo D: 2 Unstaged Changes
- Repo C: No changes

## Execution Steps

### Submodule Pushes

- Repo B:
    - Submodule Repo D:
        - Add unstaged changes
        - Commit
        - Push

### Submodule Pulls

None

### Repository Pushes

- Repo A:
    - Skip
- Repo B:
    - Add unstaged changes (inc. submodule refs)
    - Commit
    - Push
- Repo C:
    - Skip
