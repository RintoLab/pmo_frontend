## RINTO-125: consuming requirement tracking

Provider: `pmo_backend@245f33ed2c0c67a8ddfdf095db90ec590fd73a3e`, `openapi.yaml` and `deploy/requirement-lifecycle.md`. Estimate contract v0.16, otherwise v0.12. Deploy the compatible backend first; the client rejects legacy tracking data rather than substituting Task workload.

- `src/types/requirementLifecycle.ts` defines the wire types. Lists and details include `status`, `status_sequence` and `tracking`. `stage` describes documents, not lifecycle. `workload` still describes Tasks.
- The leaf's `tracking.estimate` is null (unknown, not zero), or the last successfully written `{optimistic, likely, pessimistic, difficulty, expected}`. Times are remaining effective minutes; difficulty is a separate Fibonacci value. Display the server's rounded PERT `expected`. Do not subtract elapsed time or clear the estimate on text edits.
- An aggregate has no independent estimate or difficulty. Its three columns are sums over known, open descendant leaves; the server computes PERT after summing. A partial sum has `missing_estimates > 0`; all open leaves unknown gives `estimate: null`. No open leaves gives known zero totals. Completed leaf count does not advance the parent.
- `src/api/requirementLifecycle.ts` returns `{data}` via authenticated REST. The API client supports `setRequirementEstimate(id, group)` (`PUT /estimate`); the UI reads, never initiates estimation. MCP writers use `requirement_set_estimate` if published and granted. No estimate requests, history, run status, retry or revision. A rejected write leaves the previous group in place.
- `transitionRequirement` sends the caller's command UUID and observed sequence, plus `{issue_id, evidence}` for whole-item leaf review pass. No status PATCH. On 409 re-read before deciding what to do; replay an uncertain command with its original key and payload. `getRequirementStatusLog` supplies the ordered factual log and processing minutes at `as_of`; do not compare a current estimate with those cumulative minutes.

### Reproduce the live HTTP/MCP and page check

Use a **disposable** backend test checkout at the SHA above with a fresh pgvector test DB and normal `MIX_ENV=test` setup. Install frontend dependencies with `pnpm install --frozen-lockfile`, select Chromium via `CHROME_PATH` if necessary, and use the project's Node version. From the backend root:

```sh
export FRONTEND_ROOT=/path/to/pmo_frontend
fixture=apps/rinto_pmo_web/test/requirement_lifecycle_live_test.exs
test ! -e "$fixture" && cp "$FRONTEND_ROOT/scripts/fixtures/requirement_lifecycle_live_test.exs" "$fixture" || exit 1
trap 'rm -f "$fixture"' EXIT
MIX_ENV=test mix test "$fixture" apps/rinto_pmo/test/rinto_pmo/requirement_estimate_concurrency_test.exs
```

Two scoped test agents write through the isolated MCP HTTP fixture. A missing-field write fails and changing the title preserves `30/60/120`, difficulty `5`, expected `65`. The TS client uses real Phoenix HTTP, and Chromium opens the requirement detail and its log. The time intervals are scripted in the test DB; the server calculates **135** actual minutes and retains the ten log entries. Separate database connections test complete-group concurrency. This does not publish MCP tools, test a deployed AI agent, or change scheduling.

For offline client tests run `pnpm test src/api/requirementLifecycle.test.ts src/api/requirements.test.ts`. `node scripts/check-requirement-lifecycle.mjs` exercises the list and interactive card against controlled responses.
