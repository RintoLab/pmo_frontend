# RINTO-45 · Multica chat frontend handoff

Design: PMO formal revision `01a2316f-7128-72e8-9867-d61e1b1406ab` (v1.2). Wire baseline: `pmo_backend` at `8b249dfa51ce2524ebf06d6336136f5d5c5e615f`, `openapi.yaml` and `deploy/multica-chat.md`. Browser requests use the normal PMO actor token; there is no direct Multica client, PAT or cached history.

## Actor directory (RINTO-85 / RINTO-86)

As of backend `6aaea464da9055891a119a367131a48d6d079ec4`, `/chat/agents` reads the PostgreSQL directory. Entries have `kind: agent` and `source: multica`; an empty first snapshot is valid. `/actors` returns these agents and the single human profile. Do not resolve identities from browser preferences, or substitute the human for a missing historical author.

At `/settings/profile`, save an absolute HTTP(S) avatar URL without credentials, or clear the field and save to remove it. Chat and annotation bylines use the returned URL, with a human or agent icon when the image is missing or fails. To check avatar persistence with Chromium, build the frontend and run `node scripts/check-profile-avatar.mjs` against a disposable backend (sandbox variables at the top of the script).

## Wire the existing views

- Use `listChatAgents` and `listChatSessions` from `src/api/chat.ts` (e.g. with `useAsync`). Load the server list each time the panel/list opens or is refreshed; refetch on `state.listRevision` changes. Show agent name and description from the full catalog; filter agents with `archived_at` only in draft selection. A missing agent label is not a missing session.
- The default session list contains only unarchived chats (no `status` parameter). Both list layouts label the action “Delete chat”, but it only archives. After confirmation call `archiveChatSession(id)` with the existing PMO actor credential. Remove the row only on a matching archived receipt; on failure keep it available for retry or refresh. History remains readable by session ID.
- Keep one `useMulticaChat()` controller per mounted window. `startDraft(agent?)` and `selectAgent(agent)` do not write remotely. `showList()` cancels a local draft or leaves the current session channel; a retained dock should call it on actual close. `openSession(session)` reads the same Multica session using the server-provided ID. Use `view.session.agent_id` as read-only after creation. Preserve the composer identity when the same draft becomes an established session; changing its React key at that transition could discard a failed first send and its attachment references.
- `controller.send(content, composerRefs, currentPageRefs)` captures per-message refs, preserves the original order of composer `reference#N` markers, and appends any missing page refs. Resolve the current page at submit time, not when the session opens. Retain composer input and attachments on error and clear them only after a successful send. The PMO backend returns canonical `rinto://` links in history; render those persisted contents with the existing Markdown/reference resolver. A receipt is not a message row and is not agent completion.
- Render `view.thread.messages` once per message `id`. Render `view.thread.runs` separately (one provisional entry per `taskId`, `chatRunText(run)` for its ordered text). Do not coalesce distinct persisted assistant rows or append completion text to a provisional row. Use `view.thread.olderCursor` with `controller.loadOlder()`; `controller.refresh()` reads latest history and requests a pending snapshot when joined. Separate loading flags from `view.realtime` and the recoverable problems; disconnect alone neither removes history nor completes a run.
- Disable sending and switching views while `state.sending`; only a session with `access: 'active'` accepts follow-ups. Treat `archived` as read-only and `missing` as terminal for the window. Read-only/deleted are distinct from `realtimeProblem`, `historyProblem`, `metadataProblem`, and `olderProblem`. `chatProblem(error)` exposes action/REST codes for UI messages, including PMO authentication vs. upstream credentials or timeout.
- If initial create is uncertain, `view.uncertainCreate` exposes same-agent candidates after reloading the server list. Do not assume which was created; let the user verify and explicitly open the existing session or abandon the draft. If the session ID is known and a write is uncertain, show `view.sendFailure` and an explicit `retrySend()` action. The controller checks history before an ambiguous retry, preserves the original UUID/body/refs, and never retries a write automatically. The contract does not expose a submission ID in history; identical text is not proof of delivery.

The conversation page, global dock and document dock use `ConversationChatPanel` with one controller per window. Document annotations can still open the PMO topic's proposal working set; `/conversations` never acts as chat fallback. The task and requirement cards retain manual planning writes, and document formalization/filing remains manual. The local browser fixture asserts frontend behavior using REST and Phoenix doubles only. Validate PMO ↔ Multica continuation and reconnect separately in an authorized paired PMO test environment; do not clean up legacy data on first cutover.

## Verification commands

```sh
pnpm test src/api/chat.test.ts src/api/chatChannel.test.ts src/lib/chatThread.test.ts src/lib/chatWindow.test.ts
pnpm test
pnpm build
pnpm exec oxlint src
node scripts/check-multica-chat.mjs
node scripts/check-workset-references.mjs
```
