# Config System

Config loading, validation, default-merging for submarine.json.

## Purpose
Loads submarine.json, validates with Zod, applies defaults, resolves paths.

## Public API
- `loadConfig(path?)` - Load and validate config
- `resolveConfig(config)` - Apply defaults and resolve paths

## Constraints
- All dependsOn must reference existing repo names
- No duplicate repo names
- Paths resolved to absolute
