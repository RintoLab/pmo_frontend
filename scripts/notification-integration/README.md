# Notifications: browser / backend check

## Shared management fixtures (RINTO-296)

`management.json` contains synthetic wire samples, not a live configuration or a sequence of writes. Never send requests to its example URLs. For a paired run substitute the disposable server's IDs and origin. The keys below name fixture objects, not extra JSON envelopes. Management paths are relative to `/api/v1/notifications`.

| Operation | Sample and expected behavior |
| --- | --- |
| GET `/events`, `/inbound-webhooks`, `/targets` | `catalog`, `sources` (same name, distinct A/B), `targets`. Each address supports the three external types; none are selected by default. |
| POST `/inbound-webhooks` | Send only `name`; 201 `createdSource` (C). Source reads and creation are no-store. Adding C never updates a rule. |
| GET `/rules` | `rules`: Old has no active inputs; Mixed retains A and PMO, not the retired selector of the same type; Paused is valid but disabled. Only `inputs` carries the full configuration. |
| POST `/rules` | `createRule` → 201 `createdRule`. Read-only source and retirement metadata do not round-trip in writes. |
| PUT `/rules/{id}` | After explicit confirmation, `replacePure` (all three steps reselected, disabled) or `replaceMixed` (keep both targets). 200 returns the saved rule. Do not send the pre-edit selection set. |
| PATCH `/rules/{id}` | Send only `enabled`; 200 `toggle` closes Mixed without removing anything. Enabling Old or submitting incomplete selectors, even disabled, gives 422 `errors.invalidRule`. |
| GET `/rules/{id}/history`, `/receipts/{id}` | `history` and `legacyReceipt` refer to Mixed's `latest`; the recorded address is unknown, not A. The original target version differs from today's. `missingKeyReceipt` lacks a recoverable original key. `agentReceipt` retains the sender's whitespace and original event even with `no_match`. Receipt reads are no-store. |

Inbound POST `/webhooks/{id}` is separate from management. `admission.accepted` (202) and `admission.duplicate` (200) share `admission.location` and the Agent receipt ID. A changed payload with that key returns 409 `errors.conflict`. Missing/conflicting signals and retired event types use 422 `errors.missing`, `errors.protocol`, `errors.retired` respectively. An ignored native event has an empty 204, not a receipt. A 503 `errors.unavailable` is not proof of rejection; don't repeat a management write on an unknown result. A non-retryable delivery gives 409 `errors.retry`; refresh rather than re-enqueue.

## Browser checks with HTTP fixtures

Use Node 24.10.0, the repository pnpm and Playwright Chromium (`CHROME_PATH` can override the executable). At the frontend root:

```sh
pnpm install --frozen-lockfile && pnpm lint && pnpm test && pnpm build
export SCREENSHOT_DIR="$PWD/screens-fixture" WORKBENCH_SCREENSHOTS="$PWD/screens-workbench"
node scripts/check-notification-settings.mjs
node scripts/check-notification-focus.mjs
node scripts/check-notification-deletion.mjs
node scripts/check-persistent-target-recovery.mjs
node scripts/check-publish-webhooks.mjs
node scripts/check-workbench-topbar.mjs
```

Run `node scripts/check-notification-proxy-logs.mjs` on a local Linux Docker host with `infra/release/Dockerfile`'s pinned Nginx image present. It uses the production template and a loopback HTTP fixture to check that 200 / 401 / malformed JSON 400 do not expose synthetic query or authorization markers in Nginx logs. A non-API control must still log. This is not a Phoenix logging or deployment check.

These are **not** API acceptance tests. Settings includes the Agent scenarios, partial Bot registration, stale responses and recovery. A 422 can be corrected in the same draft. A 503 or lost acknowledgment requires a fresh read before another decision. A failed read after a successful write only needs a read retry. Do not infer success from a duplicate name.

## Paired check with Phoenix and PostgreSQL

Use the RINTO-296 backend contract and migrations (tested with `e1daa8848710dadf0e108a240c4e1e393a3e65fe`, Elixir 1.20.2 / OTP 29). Build the frontend as above. In a separate terminal, prepare a **dedicated, disposable** pgvector PostgreSQL instance on a private network. Do not expose its port publicly. Set `DB_HOST`, `DB_USER` and `DB_PASSWORD` to this instance only; verify the container address, role and port 5432 before creating the database. Do not run competing tests against this instance.

From the backend umbrella root, set `FRONTEND` to the absolute paired frontend root, then:

```sh
export MIX_ENV=test MIX_TEST_PARTITION=r64
export SCREENSHOT_DIR="$FRONTEND/screens-paired"
mix deps.get --check-locked && mix ecto.create && mix ecto.migrate
# Verify current_database() = rinto_pmo_testr64 and the vector extension on the disposable instance.
VERIFY_NOTIFICATION_DELETION=1 mix run "$FRONTEND/scripts/notification-integration/sandbox.exs"
```

Keep the partition guard. The test uses the test actor, manual Oban queues, ephemeral loopback Phoenix, Vite and outbound receivers, and Req.Test instead of Feishu. The browser substitutes configuration and unrelated shell counts, not notification API data. No real accounts, external callbacks or repository changes are needed. The endpoint origin is restored after each case. Remove the disposable database/container and network afterwards. Shared SQL sandbox results do not prove migration safety, independent transaction races or draining production queues.

- Create same-name A and B, copy their complete URLs after reload, save and reopen separate routes, then create C. At A, workflow start → development, completion → development and QA, Agent → QA. B and C receive no deliveries. Compare an Agent key equal to the Gitea hash, the same Agent key across addresses, duplicate 200 and conflict 409.
- Recovery (UI-01 / ENG-03): a second client deletes the draft's A (204) and creates a new A with a different UUID. Check the real 422, retained old identity, event and target counts, cancellation and focus, explicit correction, keyboard focus on the trigger after saving, Tab and reopen. Test new rules at 1440/390/320 and mixed replacements at 1440/320, including English at 320. Verify that returning from confirmation writes nothing, then send once with the new choices. Post both protocols and count only the selected inbound/target pairs. A separate 422 after deleting only an unselected source must leave the saved selection intact. The two HTTP clients share one SQL sandbox; this is not a concurrent transaction test.
- An existing PMO rule can include `fact.created`, `habit.created`, `skill.created`, `skill.updated`, and `skill.source_review_needed` even though none of them is available for new selections. Verify list, off/on and explicit replacement without writing any old type back. These selectors are not retired global inputs. This test seeds the stored rows directly and does not prove migration behavior.
- Retain a real B delivery, seed the retired state, then replace through the UI. For one workflow start per address, expected **delivery counts** on A/B/C: retired and unnamed 0/0/0; A only 1/0/0; A+B with two targets 2/2/0. On that last rule Agent goes to both targets on A only. Check the receipt, instance, completed jobs, delivery IDs and captured idempotency keys. Toggling a mixed rule back on restores only the explicit and PMO inputs.
- Compare the two synthetic cards in `agent-events.json` with persisted data, authorized lookup, browser text and captured Bot messages. Test unmatched, success and rejection; verify a Gitea completion updates the start message. Exercise long-name 422 correction on desktop and mobile.
- Verify legacy publication protection, two rules sharing a Bot, single-delivery retry with the same key, attempts after reload, output removal, disabled references, concurrent and in-flight deletion blockers, retained history and refusal to retry a removed Bot. The deletion flag also tests real 204/409 and the removed address's 404.

## Cutover

Copy the complete named URL from Sources. Capabilities are not subscriptions: explicitly select each address and event, then check all destinations. No singular endpoint fallback or implicit subscription for future addresses. During cutover, freeze management writes and retire old clients; verify fresh assets with the paired API before reopening writes. If verification fails, keep writes blocked. Follow the backend cutover runbook for consistent pre-write recovery; after new writes, fix forward. No Skill or sender environment changes are performed here.
