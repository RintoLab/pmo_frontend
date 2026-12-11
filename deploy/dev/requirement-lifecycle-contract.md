## RINTO-125: consuming requirement tracking

RINTO-266 (Spec v2 / Plan v1) changes the lifecycle and tracking response together. Use a seven-state backend and frontend in the same window; this frontend does not accept the previous status vocabulary or aggregate shape. Use the paired backend's `openapi.yaml` for wire fields. A valid JSON response with an incompatible schema prompts a refresh; transport/JSON failures use the usual error. No production data is used by the checks below.

- `src/types/requirementLifecycle.ts` defines the wire types. Lists and details include `status`, `status_sequence` and `tracking`. `stage` describes documents, not lifecycle. `workload` still describes Tasks.
- The leaf's `tracking.estimate` is null (unknown, not zero), or the last successfully written `{optimistic, likely, pessimistic, difficulty, complexity, expected}`. Times are full-duration effective minutes (analysis, execution and acceptance, including work already done but excluding waits); difficulty is a Fibonacci value and complexity is an independent integer from 1 to 5. Both are required on write. Display the server's rounded PERT `expected` without subtracting elapsed time. Text edits and closure preserve the last estimate. An estimate-only write does not change `updated_at`.
- An aggregate has no independent estimate or difficulty. Known estimates of descendant leaves, including completed leaves, are summed column by column before the server computes PERT. A partial sum has `missing_estimates > 0` and is labelled as a known subtotal, not as a complete budget. Completed leaves without an estimate remain in the drill-down. A `null` subtotal is unknown, not zero. Leaf completion progress is separate from time spent and does not advance the parent. The treatment of cancelled leaves is outside R41-04.
- `src/api/requirementLifecycle.ts` returns `{data}` via authenticated REST. The API client supports `setRequirementEstimate(id, group)` (`PUT /requirements/:id/estimate`); the UI reads, never initiates estimation. The fixture grants `tool:requirement_set_estimate` but calls the published MCP tool `requirement-set_estimate`. The grant key and wire name are not interchangeable. No estimate requests, history, run status, retry or revision. A rejected write leaves the previous group in place.
- `transitionRequirement` sends the caller's command UUID and observed sequence, plus `{issue_id, evidence}` for whole-item leaf review pass. No status PATCH. On 409 re-read before deciding what to do; replay an uncertain command with its original key and payload. `getRequirementStatusLog` supplies the ordered factual log and processing minutes at `as_of`; keep those cumulative minutes separate from the displayed full-duration estimate. Estimate minus actual can be negative and would be a budget difference, not remaining work; it is not stored.

### Reproduce the v14 list-to-detail path

The PMO Home workbench and `/requirements/:id` use the same authenticated tree/detail records as before. Title and status filter the full visible tree; a matching descendant can be a top-level search result with its parent name as context. Links enter a standard page. On return to the originating browser entry, the mounted list restores its expanded branches, scroll position and link focus.

Use a fresh disposable backend test database. Copy `scripts/fixtures/requirement_workbench_live_test.exs` into `apps/rinto_pmo_web/test/` in that backend checkout and run `MIX_ENV=test mix test apps/rinto_pmo_web/test/requirement_workbench_live_test.exs` with `FRONTEND_ROOT` and `CHROME_PATH` as below. Set `REQUIREMENT_WORKBENCH_SCREENSHOTS` to save desktop and narrow viewport evidence. The test exercises real Phoenix data, including stable reference resolution, nested navigation, editing, commands and the status log. It also checks R41-04 with a fixed cutoff across completion: actual/estimate remains 60/100, or 60/40 with one missing estimate, while progress changes from 0/2 to 1/2. REST list/detail/tracking and an isolated scoped MCP HTTP reader must return the same aggregate for both direct and nested leaves. Both viewports open the completed unestimated leaf from the missing list. Delete the copied fixture after testing.

Requirements are created and managed without projects (`POST /requirements`, `/requirements/:id`). Existing linked document actions continue through the document reader.

### Reproduce the live HTTP/MCP and page check

Use the paired **disposable seven-state backend** with a fresh pgvector test DB and normal `MIX_ENV=test` setup. Apply migrations before adding fixture data. Install frontend dependencies with `pnpm install --frozen-lockfile` using Node 24.10.0, select Chromium via `CHROME_PATH` if necessary, then run from the backend root:

```sh
export FRONTEND_ROOT=/path/to/pmo_frontend
fixture=apps/rinto_pmo_web/test/requirement_lifecycle_live_test.exs
test ! -e "$fixture" && cp "$FRONTEND_ROOT/scripts/fixtures/requirement_lifecycle_live_test.exs" "$fixture" || exit 1
trap 'rm -f "$fixture"' EXIT
MIX_ENV=test mix test "$fixture" apps/rinto_pmo/test/rinto_pmo/requirement_estimate_concurrency_test.exs
```

Two scoped test agents write through the isolated MCP HTTP fixture. The agents write after 15 effective minutes of analysis. An estimate-only write preserves `updated_at`; a missing-field write fails. Changing the title and closing the leaf preserve `30/60/120`, difficulty `5`, complexity `3`, expected `65`. The TS client uses real Phoenix HTTP, and Chromium opens the requirement detail and its log. The time intervals are scripted in the test DB; the server calculates **135** actual minutes and retains the ten log entries. Separate database connections test complete-group concurrency. This does not publish MCP tools, test a deployed AI agent, or change scheduling.

For offline client tests run `pnpm test src/api/requirementLifecycle.test.ts src/api/requirements.test.ts`. `node scripts/check-requirement-lifecycle.mjs` exercises the list and interactive card against controlled responses.
