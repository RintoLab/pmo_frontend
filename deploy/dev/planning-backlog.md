## Planning / Backlog

UI baseline: RINTO-201 rev. 2 (menu, search, desktop/wide and narrow context panels), RINTO-202 (automatic and specific date entry), RINTO-205 (full Backlog/filter scope), RINTO-206 (inline two-click removal). RINTO-131 follows Kenton’s approved *叶子需求入排 v1*, with frontend [PR #59](https://gitea.kenton.wang/Rinto/pmo_frontend/pulls/59) based on `acfd09b1d23288293e66f90044581e83cef89386` and TypeScript handoff `9a810736ddd13f674495cd1e11cda798e648e4a0`. The v1.1 UI follows Kenton’s approved revision (frontend baseline `87eeb57db2060b6b1fc01374ad55a4250e68a480`). For Kenton’s approved v1.2 / v1.2.2, pair [PR #59](https://gitea.kenton.wang/Rinto/pmo_frontend/pulls/59) (TypeScript handoff `50d8654`) with migrated backend [PR #70](https://gitea.kenton.wang/Rinto/pmo_backend/pulls/70) at `d59515c0dc75b5e09d8c7137142901208b11966d`. Use an empty scheduling database for verification. The migration refuses existing v1.1 intents; see backend `RINTO-131-schedule-cutover.md` for the required review. Do not release either side independently.

- `/planning` shows the three-entry context menu and week board; `/planning?tab=schedule` replaces the menu with Backlog. Calendar and calibration retain their separate tabs. The week board does not read Task history, dependencies, Task allocations or Task cards. The requirement title opens `/requirements/:id`.
- `GET /requirements?parent_id=all` supplies membership and card details across projects. The Backlog contains open leaves without a schedule intent, including unestimated leaves, under their open ancestors. Search (name/priority/ANY/ALL labels), sort and session-restored conditions affect the Backlog only. Filtered parents still send the original parent ID; the server resolves their whole subtree.
- Drag a pending leaf or parent onto a week/day, or choose a date with the calendar icon, to `POST /requirements/:id/schedule`. Auto-schedule sends no date and lets the server choose. Partial success reports added and skipped counts/reasons by leaf; zero additions are never reported as success. No separate start/estimate/lifecycle request is sent.
- `GET /requirement-schedule` supplies whole-week capacity and daily allocation minutes. Cross-week cards share the leaf ID. Actual, estimate, overrun and per-day allocated minutes are separate labels; the UI does not allocate capacity or treat overrun as remaining work. For date-filtered queries, `GET /requirements?parent_id=all&scheduled_from=…&scheduled_to=…` returns one row per leaf for the exact inclusive dates (the board API rounds to whole weeks).
- v1.1: Dropping onto the current week header uses today as the earliest start, not Monday. The narrow-screen date picker uses the same default for new items. Explicit day drops, entries on earlier days, and future week headers are unchanged. The current week counts remaining dates (today included) with positive calendar capacity from the service, before subtracting any scheduled allocations. The secondary minutes metric is labeled as whole-week capacity. As of v1.2.2, all of these planning defaults and the Today highlight use the server’s Shanghai civil date (`today`), never the browser’s date. Explicit day inputs remain ISO dates without time-zone conversion.
- Drag an already scheduled card to change its earliest start, or use the card’s date button. This sends `PATCH /requirements/:id/schedule`. The calendar-minus control requires two clicks/activations to send a single `DELETE /requirements/:id/schedule`. Press Escape, move focus away, click elsewhere or change weeks to cancel. Dragging an already scheduled card back into Backlog is also an explicit removal. The board and Backlog reload after success or rejection; no lifecycle changes are written. Under v1.2, `planned_start_on` is only the requested earliest date, not the assigned day. The server keeps actual allocations stable, reports leaf skips when no complete slot fits in 52 weeks, and returns 422 if a move cannot keep a full allocation. Existing overcapacity remains visible at both day and week level without moving the cards.

### Reproduce with an isolated real service

On the candidate frontend, run `pnpm install --frozen-lockfile`, `pnpm lint`, `pnpm test`, and `pnpm build`. Run `CHROME_PATH=/path/to/chrome-headless-shell node scripts/check-planning-drag.mjs` for controlled rejection, duplicate drop, cancellation and keyboard confirmation.

In a **disposable backend checkout** at the provider SHA, use the normal Elixir test dependencies and an isolated pgvector DB. On Linux with Docker bridge networking:

```sh
export FRONTEND_ROOT=/absolute/path/to/pmo_frontend
export PLANNING_SHOTS="$FRONTEND_ROOT/../planning-shots"
export CHROME_PATH=/path/to/chrome-headless-shell
export DB_USER=postgres DB_PASSWORD=planning_fixture MIX_ENV=test ERL_FLAGS='+S 4:4'
db=$(docker run --rm -d -e POSTGRES_PASSWORD="$DB_PASSWORD" pgvector/pgvector:pg17)
export DB_HOST=$(docker inspect -f '{{range .NetworkSettings.Networks}}{{.IPAddress}}{{end}}' "$db")
fixture=apps/rinto_pmo_web/test/planning_live_test.exs
test ! -e "$fixture" || { docker stop "$db"; exit 1; }
trap 'rm -f "$fixture"; docker stop "$db" >/dev/null' EXIT
until docker exec "$db" pg_isready -U postgres >/dev/null; do sleep 1; done
cp "$FRONTEND_ROOT/scripts/fixtures/planning_live_test.exs" "$fixture"
mix deps.get && mix test "$fixture" --timeout 180000
```

The fixture starts loopback Phoenix HTTP in the test SQL sandbox, with test auth and real domain contexts. It creates requirements in two projects, without any Task. Chromium exercises the independent 200m actual/10m estimate/190m overrun, all 65m on Monday while the Friday 20m gap stays free, with a matching date-filtered list, filtered parent scheduling and per-leaf skip reasons, retry, real 401 rejection, and narrow-screen reschedule/removal and refresh. The fixture asserts that requirements retain their lifecycle log and Multica links. The v1.1 regression uses a deterministic Wednesday date in the browser response with real calendar and allocation data, and checks closure/reopen against real persisted plans. The v1.2.2 case uses unmodified service responses and fixes the London and Shanghai browser clocks to Monday 17:00 UTC. It checks the shared highlight, explicit Monday and automatic start, 480+120 on either side of a holiday, no-capacity skips, and persisted conflict badges. Screenshots at 1440×920/1080 and 390×844 are written to `PLANNING_SHOTS`. MCP delivery remains in RINTO-137.
