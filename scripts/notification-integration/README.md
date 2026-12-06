# Notifications: browser / backend check

For RINTO-99, use `node scripts/check-notification-deletion.mjs` after building to test navigation, legacy links, and deletion interactions with browser HTTP fixtures. Fixtures are not API acceptance. With a backend checkout containing the RINTO-98 DELETE APIs, set `VERIFY_NOTIFICATION_DELETION=1` when running the sandbox below to additionally test real DELETE responses and list refreshes, disabled references, retained history, and the removed source URL. Never use production for these checks.

Use a `pmo_backend` checkout containing the RINTO-88 inbound-source / rule `inputs` APIs and migrations. For the UI-only suite run `pnpm build && node scripts/check-notification-settings.mjs` at the frontend root. It uses HTTP fixtures for workbench navigation and keyboard focus on desktop and mobile, the read-only event catalog and its loading/empty/error states, rule history and list context, source creation and clipboard fallback, instance and legacy rule edits, and the QR flow. `SCREENSHOT_DIR` enables screenshots; `CHROME_PATH` overrides Playwright's Chromium executable.

The paired check runs Chromium against the **built frontend**, a real loopback Phoenix endpoint, a disposable PostgreSQL/pgvector database and a separate loopback webhook listener. No management response or delivery history is mocked. Only unrelated shell counters and the external Feishu service are substituted. A and B are seeded ready bindings; scanning/registration is covered separately by the browser fixtures, not a real Feishu account.

1. Check out `pmo_backend` with the RINTO-98 DELETE APIs for the deletion scenario (verified against PR #35 at `2384a1e0ce6cdc2ca1e41cd750b8d91134fe9029` with `pgvector/pgvector:pg17`). Prepare a **dedicated** disposable PostgreSQL/pgvector instance. Never reuse a shared or production database. Point `DB_HOST`, `DB_USER`, `DB_PASSWORD` at that instance. Verify its identity and connectivity; the backend test configuration uses port 5432. Use its supported Elixir/OTP versions.
2. Build the frontend (`pnpm install --frozen-lockfile && pnpm build`); install Playwright Chromium if not already present.
3. From the backend umbrella root:

   ```sh
   export MIX_ENV=test MIX_TEST_PARTITION=r64
   mix deps.get --check-locked && mix ecto.create && mix ecto.migrate
   VERIFY_NOTIFICATION_DELETION=1 mix run /path/to/pmo_frontend/scripts/notification-integration/sandbox.exs
   ```

The RINTO-89 scenario creates two named Gitea sources in the browser, copies both URLs again after reload, then saves and reopens the rules. It posts the backend's sample workflow-run payload to each copied URL (loopback only), drains real Oban jobs and checks exact deliveries: A start → development; A completion → development and QA; B start/completion → neither. The browser verifies one trigger per rule and expands the delivery records. No Git server, repository webhook configuration, or Feishu chat is needed for that scenario.

The existing notification scenarios use the backend SQL sandbox, an ephemeral actor and a new loopback port for each listener. It edits a persisted multi-event rule, probes a webhook, submits an event matching two rules with the same bot, inspects both histories, adds B without changing either subscription, retries only the failed webhook and checks the attempt log after reload. It checks per-delivery identities and identical inbound replay separately. The cutover phase verifies an existing enabled publication webhook blocks a new publication subscription until explicitly disabled; the removal phase verifies the affected rule keeps its original delivery history, while the next event still sends to the other rule’s Bot A. Bot retirement verifies a disabled rule reference, a concurrent reference plus in-flight delivery (real 409), an in-flight-only refusal, success after the delivery finishes, the retained failed attempt, and rejection of future retries to the removed bot. The ephemeral servers and browser exit with the test. Remove the dedicated database/container afterwards.
