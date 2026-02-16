# Submarine

Multi-repo commit orchestrator with dependency-aware ordering.

Submarine automates git commits across multiple repositories, respecting dependency relationships and committing in topologically sorted order. Perfect for monorepos and multi-package projects where changes span multiple codebases.

## Installation

Requires Node.js 24+.

Clone this repo and install dependencies:

```bash
git clone <repo-url>
cd submarine
npm install
```

**Option 1: Link globally**

```bash
npm run build
npm link
submarine --help
```

**Option 2: Run directly with tsx**

```bash
npx tsx src/cli.ts --help
```

## Quick Start

### 1. Initialize config

```bash
submarine init
```

Creates `submarine.json` in the current directory with a template configuration.

### 2. Edit config

Open `submarine.json` and define your repos and dependencies:

```json
{
  "repos": [
    {
      "name": "core-lib",
      "path": "../core-lib",
      "dependsOn": []
    },
    {
      "name": "my-app",
      "path": "../my-app",
      "dependsOn": ["core-lib"]
    }
  ],
  "defaults": {
    "addStrategy": "tracked",
    "skipClean": true,
    "failFast": false,
    "detachedHeadPolicy": "skip"
  }
}
```

### 3. Validate config

```bash
submarine validate
```

Checks config validity and lists all configured repos with their dependencies.

### 4. Dry run

```bash
submarine commit -m "Fix: update dependencies" --dry-run
```

Shows what would happen without actually committing. Displays:
- Commit order (respecting dependencies)
- Number of changes in each repo
- Which repos will be skipped
- Current branch for each repo

### 5. Commit

```bash
submarine commit -m "Fix: update dependencies"
```

Executes the plan. Repos with dependencies commit first, then their dependents. Skips clean repos by default.

## CLI Reference

### Global Options

| Flag | Short | Type | Default | Description |
|------|-------|------|---------|-------------|
| `--message` | `-m` | string | required | Commit message (used for all repos) |
| `--config` | `-c` | string | `submarine.json` | Config file path |
| `--dry-run` | `-n` | boolean | false | Preview without committing |
| `--verbose` | `-v` | boolean | false | Show detailed execution logs |
| `--fail-fast` | | boolean | false | Stop on first error |
| `--only` | | string | | Comma-separated repo names to include |
| `--exclude` | | string | | Comma-separated repo names to exclude |
| `--add-strategy` | | string | from config | Override: `all`, `tracked`, `staged` |
| `--force` | | boolean | false | Force overwrite (init only) |
| `--help` | | boolean | false | Show help |
| `--version` | | boolean | false | Show version |

### Commands

#### `submarine commit`

Commit changes across repos in dependency order.

```bash
# Basic commit
submarine commit -m "Update dependencies"

# Dry run
submarine commit -m "Update dependencies" --dry-run

# Only specific repos
submarine commit -m "Fix bug" --only core-lib,utils

# Exclude repos
submarine commit -m "Docs" --exclude docs,examples

# Verbose output
submarine commit -m "Release v1.0" -m "Release v1.0" -v

# Force fail-fast on error
submarine commit -m "Changes" --fail-fast

# Override add strategy
submarine commit -m "Stage all changes" --add-strategy all
```

#### `submarine status`

Show status of all configured repos.

```bash
submarine status
submarine status -c custom-submarine.json
```

Output table:

| Field | Meaning |
|-------|---------|
| NAME | Repo name from config |
| PATH | Path to repo directory |
| BRANCH | Current branch or commit SHA |
| STATUS | Changes: `3S 2M` (staged/modified), `CONFLICT`, `REBASING`, `clean` |

Example:

```
NAME        PATH         BRANCH         STATUS
core-lib    ../core-lib  main           2M 1U
my-app      ../my-app    feature-x      1S 3M
docs        ../docs      (abc123def)    clean
```

#### `submarine init`

Generate config template.

```bash
submarine init
submarine init -c my-submarine.json
submarine init --force  # Overwrite existing
```

Creates `submarine.json` with template repos and default settings.

#### `submarine validate`

Validate config without executing.

```bash
submarine validate
submarine validate -c custom-submarine.json
```

Checks:
- JSON syntax
- Required fields
- Valid dependency references
- No circular dependencies

Output shows all repos, their paths, dependencies, and defaults.

## Config Reference

### File Format

Config is JSON (default: `submarine.json`). Schema available at `submarine.schema.json`.

### Root Object

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `repos` | array | yes | | Array of repo objects |
| `defaults` | object | no | | Default behavior for all repos |

### Repo Object

| Field | Type | Required | Default | Description |
|-------|------|----------|---------|-------------|
| `name` | string | no | directory basename | Display name (must be unique if specified) |
| `path` | string | yes | | Absolute or relative path to git repo |
| `dependsOn` | array | no | `[]` | Names of repos that must commit first |
| `enabled` | boolean | no | `true` | Enable/disable this repo |
| `branch` | string | no | | Expected branch name (skips if not on this branch) |
| `addStrategy` | string | no | from defaults | How to stage changes: `all`, `tracked`, `staged` |

### Defaults Object

| Field | Type | Default | Description |
|-------|------|---------|-------------|
| `addStrategy` | string | `tracked` | Staging strategy: `all`, `tracked`, `staged` |
| `commitMessage` | string\|null | `null` | Default commit message (null prompts at runtime) |
| `skipClean` | boolean | `true` | Skip repos with no changes |
| `failFast` | boolean | `false` | Stop on first error |
| `detachedHeadPolicy` | string | `skip` | Handle detached HEAD: `skip`, `error`, `commit` |

### Add Strategies

**`tracked`** (default)

```bash
git add -u
```

Stages only tracked files that changed. Safe, doesn't include untracked files. Best for general use.

**`all`**

```bash
git add -A
```

Stages all changes including untracked files. Use when you want everything committed.

**`staged`**

Uses only pre-staged changes. Doesn't run `git add`. Use when you manually stage via `git add`.

### Example Config

```json
{
  "repos": [
    {
      "name": "database",
      "path": "../db-package",
      "dependsOn": [],
      "branch": "main"
    },
    {
      "name": "api",
      "path": "../api-service",
      "dependsOn": ["database"],
      "addStrategy": "all"
    },
    {
      "name": "web-client",
      "path": "../frontend",
      "dependsOn": ["api"],
      "branch": "develop"
    },
    {
      "name": "docs",
      "path": "../docs",
      "dependsOn": [],
      "enabled": false
    }
  ],
  "defaults": {
    "addStrategy": "tracked",
    "skipClean": true,
    "failFast": false,
    "detachedHeadPolicy": "skip"
  }
}
```

### Dependency Rules

- **Circular dependencies** are detected and rejected with error
- **Shared dependencies**: If both A and B depend on C, C commits only once (before both)
- **Multiple dependencies**: A repo can depend on multiple repos: `"dependsOn": ["base", "config", "utils"]`
- **Transitive**: If A → B → C, all three are ordered correctly (B before A, C before B)

### Branch Awareness

If `branch` is specified, that repo is skipped if not on that branch:

```json
{
  "name": "stable",
  "path": "../stable-repo",
  "branch": "main"  // Only commits if on 'main' branch
}
```

### Detached HEAD Handling

Set `detachedHeadPolicy` to control behavior when repos are in detached HEAD state:

- **`skip`** (default): Log warning, skip repo
- **`error`**: Halt execution with error
- **`commit`**: Allow commit in detached HEAD state

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                     CLI Interface                        │
│              (parse args, dispatch commands)             │
└──────────────────────────┬────────────────────────────┬──┘
                           │                             │
                    ┌──────▼──────────┐        ┌────────▼─────┐
                    │   Config Loader  │        │  Git Manager  │
                    │  (read & parse)  │        │  (git queries)│
                    └──────┬──────────┘        └────────┬─────┘
                           │                             │
                    ┌──────▼─────────────────────────────▼──────┐
                    │          Planner System                    │
                    │  1. Scan repos (status, branch, changes)  │
                    │  2. Build dependency graph                │
                    │  3. Topological sort (Kahn's algorithm)   │
                    │  4. Detect cycles & skip conditions       │
                    └──────┬──────────────────────────────────┬─┘
                           │                                   │
                    ┌──────▼────────────────────────────────┐  │
                    │      Execution Plan Generated         │  │
                    │  (ordered list of repos + metadata)   │  │
                    └──────┬────────────────────────────────┘  │
                           │◄──────────────────────────────────┘
                    ┌──────▼─────────────────────────┐
                    │   Executor                      │
                    │  (git add, git commit per repo) │
                    │  (fail-fast / continue modes)   │
                    └──────┬──────────────────────────┘
                           │
                    ┌──────▼────────────┐
                    │  Output & Results │
                    │  (commit SHAs,    │
                    │   errors, summary)│
                    └───────────────────┘
```

## Features

- **Dependency-aware ordering**: Respects `dependsOn` declarations using topological sort
- **Cycle detection**: Aborts if circular dependencies found
- **Dry-run mode**: Preview changes before committing
- **Flexible staging**: Choose between `tracked`, `all`, or `staged` strategies
- **Branch awareness**: Skip repos not on expected branch
- **Detached HEAD policy**: Control handling of detached HEAD states
- **Fail-fast or continue**: Stop on first error or accumulate and report all
- **Selective execution**: Use `--only` and `--exclude` to target specific repos
- **Clean repo skip**: Avoid empty commits with `skipClean: true`
- **Cross-platform**: Works on Windows, macOS, Linux
- **Clear output**: Detailed progress during execution, comprehensive error messages

## Requirements

- Node.js 24 or later
- Git 2.0+
- All repos must be local git repositories

## Exit Codes

| Code | Meaning |
|------|---------|
| 0 | Success (all repos committed or skipped) |
| 1 | Config error or validation failure |
| N | Number of repos that failed to commit |

## Common Workflows

### Release Across Monorepo

```bash
# Verify before release
submarine status

# Dry run
submarine commit -m "Release v2.1.0" --dry-run

# Execute
submarine commit -m "Release v2.1.0"
```

### Update Dependency Versions

```bash
# Only touch affected repos
submarine commit -m "Bump @myorg/base to 1.2.0" \
  --only myapp,webui,cli \
  --dry-run

submarine commit -m "Bump @myorg/base to 1.2.0" \
  --only myapp,webui,cli
```

### Force All Changes (Careful)

```bash
submarine commit -m "Lint fixes" --add-strategy all
```

### Strict Mode (Stop on Error)

```bash
submarine commit -m "Critical fix" --fail-fast
```

## Troubleshooting

### Error: Config file not found

```bash
submarine init
```

### Error: Circular dependency detected

Check `submarine.json` for cycles in `dependsOn`. Example of a cycle:

```json
{
  "repos": [
    { "name": "a", "dependsOn": ["b"] },
    { "name": "b", "dependsOn": ["a"] }
  ]
}
```

Fix by removing or restructuring dependencies.

### Error: Detached HEAD

Repo is in detached HEAD state. Options:

1. Switch to a branch: `git checkout main`
2. Change config policy: `"detachedHeadPolicy": "commit"`

### No commits executed (all skipped)

Likely causes:
- All repos are clean (enable with `skipClean: false`)
- Wrong branch (check `branch` field in config)
- Repos not in correct git state

Run `submarine status` to diagnose.

### Changes not staged for commit

Try different strategy:

```bash
submarine commit -m "..." --add-strategy all
```

## License

MIT

## See Also

- `submarine.json` - Config file for your project
- `submarine.schema.json` - JSON schema for validation
