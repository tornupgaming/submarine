# Scenario Coverage Matrix

This maps scenario specs in `scenarios/` to executable tests in `test/integration.test.ts`.

## Notes

- Scenario text uses `Push`/`Pull` terminology.
- Current implementation is a local commit orchestrator:
  - "Push" in scenarios maps to "commit executed".
  - "Pull/Update submodule" maps to "submodule workspace synced to target SHA and parent gitlink staged/committed".
- No remote `git push` is performed by Submarine.

## Matrix

| Scenario | Status | Covered By |
|---|---|---|
| `scenarios/01-basic.md` | Covered | `test/integration.test.ts:88` (`commits repos with linear dependencies in order, skips clean repo`) |
| `scenarios/02-submodule-basic.md` | Covered | `test/integration.test.ts:398` (`parent + dirty submodule -> both commit with SHA update`), `test/integration.test.ts:445` (`clean submodule -> skipped`) |
| `scenarios/03-submodule-detached-head.md` | Covered | `test/integration.test.ts:704` (`detached HEAD submodule + skip policy -> skips submodule and parent`) |
| `scenarios/04-submodule-shared.md` | Covered | `test/integration.test.ts:576` (`shared submodule: dirty in one parent updates sibling parent ref`) |
| `scenarios/05-submodule-multiple.md` | Covered | `test/integration.test.ts:632` (`multiple shared submodules: updates propagate across parents before parent commits`) |

## Additional Relevant Tests

- `test/integration.test.ts:487`: detached HEAD submodule commits when policy is `commit`.
- `test/integration.test.ts:534`: submodule auto-detection disabled behavior.
