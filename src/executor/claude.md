# Executor System

Sequential plan execution with progress reporting.

## Purpose
Executes ExecutionPlan by iterating repos in order, calling git operations, emitting progress events.

## Public API
- `ExecutorOptions` interface
- `ProgressEventType` type
- `ProgressEvent` interface
- `executePlan()` function

## Constraints
- Sequential execution (plan order maintained)
- Skips repos with willSkip=true
- failFast stops on first error
- Progress events fire for all state transitions
- ProgressEventType: 'start' | 'skip' | 'add' | 'commit' | 'success' | 'sha-update' | 'error'
- SHA updated after submodule commits
