Assume all repositories are in the project configuration.

## Starting Repo State

- Repo A: No changes
- Repo B: 1 Unstaged Change
    - Submodule Repo D: No changes
    - Submodule Repo E: 1 unstaged change
    - Submodule Repo F: 1 unstaged change
- Repo C: 1 Unstaged Change
    - Submodule Repo D: 1 unstaged change
    - Submodule Repo E: No changes

## Execution Steps

### Submodule Pushes

- Repo B:
    - Submodule Repo E:
        - Add unstaged changes
        - Commit
        - Push
- Repo B:
    - Submodule Repo F:
        - Add unstaged changes
        - Commit
        - Push
- Repo C:
    - Submodule Repo D:
        - Add unstaged changes
        - Commit
        - Push
        
### Submodule Pulls

- Repo B:
    - Submodule Repo D:
        - Update submodule
- Repo C:
    - Submodule Repo E:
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
