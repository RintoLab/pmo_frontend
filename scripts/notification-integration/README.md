# Notification settings: browser / backend check

The frontend requires the named-rule API in `pmo_backend` PR #19 (`c5151e1`, including the bot retirement migration). For the UI-only, deterministic error, QR, keyboard and viewport suite run `pnpm build && node scripts/check-notification-settings.mjs` at the frontend root. The optional `SCREENSHOT_DIR` enables screenshots; `CHROME_PATH` overrides Playwright's Chromium executable.

The paired check runs Chromium against the **built frontend**, a real loopback Phoenix endpoint, a disposable PostgreSQL/pgvector database and a separate loopback webhook listener. No management response or delivery history is mocked. Only unrelated shell counters and the external Feishu service are substituted. A and B are seeded ready bindings; scanning/registration is covered separately by the browser fixtures, not a real Feishu account.

1. Check out the backend revision above and prepare a **dedicated** disposable PostgreSQL/pgvector instance. Never reuse a shared or production database. Point `DB_HOST`, `DB_USER`, `DB_PASSWORD` at that instance. Verify its identity and connectivity; the backend test configuration uses port 5432. Use its supported Elixir/OTP versions.
2. Build the frontend (`pnpm install --frozen-lockfile && pnpm build`); install Playwright Chromium if not already present.
3. From the backend umbrella root:

   ```sh
   export MIX_ENV=test MIX_TEST_PARTITION=r64
   mix deps.get --check-locked && mix ecto.create && mix ecto.migrate
   mix run /path/to/pmo_frontend/scripts/notification-integration/sandbox.exs
   ```

The test uses the backend SQL sandbox, an ephemeral actor and a new loopback port for each listener. It edits a persisted multi-event rule, probes a webhook, submits an event matching two rules with the same bot, inspects both histories, adds B without changing either subscription, retries only the failed webhook and checks the attempt log after reload. It checks per-delivery identities and identical inbound replay separately. The cutover phase verifies an existing enabled publication webhook blocks a new publication subscription until explicitly disabled; the removal phase verifies the affected rule keeps its original delivery history, while the next event still sends to the other rule’s Bot A. Bot retirement verifies a disabled rule reference, a concurrent reference plus in-flight delivery (real 409), an in-flight-only refusal, success after the delivery finishes, the retained failed attempt, and rejection of future retries to the removed bot. The ephemeral servers and browser exit with the test. Remove the dedicated database/container afterwards.
