Assume all repositories are in the project configuration.

## Starting Repo State

- Repo A: No changes
- Repo B: 1 Unstaged Change
    - Submodule Repo D: No changes
- Repo C: 1 Unstaged Change
    - Submodule Repo D: 1 unstaged change

## Execution Steps

### Submodule Pushes

- Repo C:
    - Submodule Repo D:
        - Add unstaged changes
        - Commit
        - Push

### Submodule Pulls

- Repo B:
    - Submodule Repo D:
        - Update submodule

### Repository Pushes

- Repo A:
    - Skip
- Repo B:
    - Add unstaged changes (inc. submodule refs)
    - Commit
    - Push
- Repo C:
    - Add unstaged changes (inc. submodule refs)
    - Commit
    - Push
