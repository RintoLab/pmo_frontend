## RINTO-125: consuming the lifecycle API

Provider: `pmo_backend@77365828cfae60a7a1bc19c34cafda82f5d8c4cc`, `openapi.yaml` and `deploy/requirement-lifecycle.md`. Deploy the compatible backend first; the client rejects legacy tracking data rather than substituting Task workload.

- `src/types/requirementLifecycle.ts` defines the wire types. List and detail records have required `status`, `status_sequence`, `scope_revision` and `tracking`. `stage` describes documents, **not** a status. `workload` still describes scheduled Tasks.
- `src/api/requirementLifecycle.ts` returns `{data}` through the existing authenticated HTTP client. All reads take an optional `AbortSignal`. `getRequirementTracking` returns the same shape as embedded `tracking`; `kind` (not `parent_id`) distinguishes a leaf from a descendant sum. On a leaf, keep `current_estimate` independent of `latest_request`: a failed attempt need not erase a previous success. Unknown remaining time is `null`, not zero. On an aggregate, show `missing_estimates` next to the known balance; `completed_leaves === total_leaves` is not a command to finish the parent.
- `transitionRequirement(id, command)` takes an explicit UUID, observed sequence, target and, for a whole-item leaf review pass, `{issue_id, evidence}`. The basic badge does not infer a review pass. Metadata `updateRequirement` cannot write status. Never silently select a new sequence on a conflict. Re-read before the next decision; replay an uncertain command with its original UUID and payload.
- `requestRequirementEstimate` sends the user's explicit request ID, kind, sequence and scope revision. `getRequirementEstimateRequest` returns the frozen input and attempt state. `retryRequirementEstimate(id, requestId, expectedAttempt)` retries the same request. No HTTP resolve call: only an authorized MCP agent returns a result. A 202 acknowledgement is not a successful prediction.
- `getRequirementStatusLog` returns server time (`as_of`), ordered events and effective minutes. `getRequirementEstimateHistory` pairs each success with its own comparison: `awaiting_completion`, `incomparable` with reason, or `comparable` with signed error (estimate minus actual). Read `comparison.actual_minutes`, not wall-clock duration or total `tracking.effective_minutes`.

### Reproduce the provider/consumer contract check

Use a **disposable** backend test checkout at the SHA above with its own pgvector PostgreSQL test database and normal `MIX_ENV=test` setup. Install this checkout's frontend dependencies with `pnpm install --frozen-lockfile`. With both repositories available, run the following **from the backend root** (choose an unused test filename; never overwrite an existing test):

```sh
export FRONTEND_ROOT=/path/to/pmo_frontend
fixture=apps/rinto_pmo_web/test/requirement_lifecycle_live_test.exs
test ! -e "$fixture" && cp "$FRONTEND_ROOT/scripts/fixtures/requirement_lifecycle_live_test.exs" "$fixture" || exit 1
trap 'rm -f "$fixture"' EXIT
MIX_ENV=test mix test "$fixture"
```

The fixture supplies synthetic clock times and two **test** estimates through MCP. The TypeScript client talks over real loopback HTTP to Phoenix in the SQL sandbox, with no fetch-response stubs. It checks all seven REST operations, command replay/409, failed-attempt retry, list/detail tracking and incomplete parent totals. A completed leaf with no Tasks has **135** effective minutes; the forecasts of **90** and **70** compare with **120** and **60** respectively (signed errors **−30**, **+10**). This verifies the transport and pairing, not real AI calibration or UI acceptance.

Offline/CI: `pnpm test src/api/requirementLifecycle.test.ts src/api/requirements.test.ts` checks the request/response and error contracts without external services.
