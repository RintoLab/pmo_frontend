## Planning / Backlog (RINTO-201, RINTO-202, RINTO-205, RINTO-206)

Design baseline: RINTO-201, `Planning-导航栏返回.html` and its two screenshots, amended by Kenton's RINTO-202 feedback on the Backlog shortcut and removal confirmation. RINTO-205 applies RINTO-201 revision 2 on frontend `main` at `384a21a`; provider `pmo_backend` `85683a1d622315c296304c0abe614a209554f866` (PR #66, migrations required). RINTO-206 follows revision 3 for card removal, superseding the dialog screenshot. No backend patch, new dependency, or offline API.

- `/planning` shows the three-entry context menu and week board. `/planning?tab=schedule` replaces the menu with Backlog. The Planning breadcrumb returns to the menu and reveals the same rail/drawer. Calendar and calibration use `tab=calendar` and `tab=calibration`. `/calendar` redirects once. Planning discards `project` and preserves task links (`?task=…`).
- `BacklogPanel` holds only the candidate picker's transient state in the UI. The committed conditions and sort are owned by Planning and restored per browser tab (session storage). Global read-scoped `GET /requirements/label-candidates?parent_id=all` supplies bound pairs. `searchRequirements` intersects name/priority with the ANY/ALL label group (`GET /requirements`, `parent_id=all`, no limit or project). Planning drops the legacy session status condition. The list, matched count and empty state use only search results present in the pending requirement tree, in server order; a separate full overview and live task pool describe expandable group membership, not filter matches. The right-hand board never consumes the matched IDs.
- Shared code provenance: RINTO-195 PR #54 `07c74ce` supplies the same `searchRequirements`, `listRequirementLabels`, `RequirementLabelFilter` and their strings. Only those shared parts were brought to `main` here; not the requirement workspace, document reader, references API or navigation changes from #54. Keep one shared implementation when integrating the two branches.
- With no committed filters, Backlog shows the full live unscheduled task pool across projects, grouped by requirement plus any ungrouped tasks. Sorting alone does not filter it.
- **Auto-schedule** is the primary button for both groups and tasks. At click time the client reads `/schedule` and `/calendar/days`, starting at UTC today (the packer's cutoff), choosing the earliest day with positive remaining minutes. An empty weekday has space unless overridden by the calendar; leave and weekend make-up days are respected. It checks the current four weeks first, then up to 52 weeks in total. If none is available it reports that window and does not write. This sets a *not-before date*, not a reservation: actual allocations, order, overflow and dependency validation remain with the existing service. Manual drag still works; the calendar icon in the narrow drawer permits a specific date without dragging.
- Group scheduling posts only the selected requirement ID and day. The service resolves the whole subtree and the success count is the returned task array length. Individual drag/drop and date picking use the same task mutation. Activate the calendar-minus icon on an adjustable scheduled card to arm it. It becomes a confirmation checkmark with a task-specific accessible name. Click elsewhere, move focus, press Escape or change weeks to cancel without writing. Activate the same button again to send one `PATCH /tasks/:id {planned_start_on: null}`. Success and rejection both reload the board and backlog. A dependency rejection leaves the plan intact; the bottom status bar reports 0 removed, 1 failed and the removal-specific reason. No lifecycle, archive or delete command is sent.

### Reproduce with an isolated real service

Install frontend dependencies (`pnpm install --frozen-lockfile`). Run `pnpm lint`, `pnpm test`, `pnpm build`. `node scripts/check-planning-drag.mjs` additionally checks drag events, duplicate drops, exceptions and task details against controlled responses.

In a **disposable backend checkout** at the provider SHA, use its normal Elixir test dependencies and an isolated pgvector DB. For example, on a Linux host with Docker bridge networking:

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

The fixture starts loopback Phoenix HTTP in the SQL sandbox; test injection delegates Actors/Projects/Tasks to the real contexts. The browser receives test auth configuration, not canned API responses. Vite proxies `/api` to that listener. No production data, deployed credentials, chat or external services are needed. The fixture creates a nested requirement group with two K/V labels, two direct sibling tasks on one leaf, a third on another leaf, one dependency, and an unrelated scheduled card.

The browser checks ordinary conditions plus ANY/ALL, nonmatching and fully scheduled groups (both zero matches), sort, cross-week group drag (all 3 tasks despite only the group title matching), inline keyboard and pointer confirmation on both viewport sizes, zero-write cancellation, one write per confirmed card, real dependency rejection (including the still-scheduled dependent's title in the status bar), successful single removals, then refresh and persisted dates/statuses via REST. The unfiltered list is compared to the real pending pool across two projects. The current week's remaining days are on leave, and next Monday's reduced capacity is occupied; the group and task shortcuts choose Tuesday. The 390px drawer also exercises manual date selection, restored filters, and the old calendar bookmark. Screenshots are written to `PLANNING_SHOTS`. See the implementation issue for evidence at the delivered commit.
