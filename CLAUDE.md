## PMO cross-worktree development

See [Compose pairing and private Tidewave handoff](deploy/dev/README.md) before starting or changing a paired instance.

## Verification & full-stack E2E guardrails

- **Pre-review checks**: Before submitting changes for review, run `pnpm lint`, `pnpm test`, and `pnpm build` (`tsc --noEmit && vite build`) so full TypeScript checking and production bundling are verified even when developing against `pnpm dev`.
- **Protected `e2e/` regression suite**: [`e2e/`](e2e/) holds the full-stack real-browser positive regression specs (`e2e/specs/*.md`) and Playwright journeys (`e2e/journeys/*.spec.ts`) executed against a live PMO Sandbox via [`infra/qa/README.md`](infra/qa/README.md).
  - Treat `e2e/` as **read-only by default** during routine feature/bug work and independent QA runs. Modify, add, or remove files under `e2e/` only when the approved `Plan` for the issue explicitly authorizes updating the regression suite.
  - Never introduce `page.route` mocks against PMO's own backend APIs inside `e2e/`, and never bypass in-app navigation by jumping directly to deep routes mid-journey.

## Skill routing

When the user's request matches an available skill, ALWAYS invoke it using the Skill
tool as your FIRST action. Do NOT answer directly, do NOT use other tools first.
The skill has specialized workflows that produce better results than ad-hoc answers.

Key routing rules:
- Product ideas, "is this worth building", brainstorming → invoke office-hours
- Bugs, errors, "why is this broken", 500 errors → invoke investigate
- Ship, deploy, push, create PR → invoke ship
- QA, test the site, find bugs → invoke qa
- Code review, check my diff → invoke review
- Update docs after shipping → invoke document-release
- Weekly retro → invoke retro
- Design system, brand → invoke design-consultation
- Visual audit, design polish → invoke design-review
- Architecture review → invoke plan-eng-review
- Save progress, checkpoint, resume → invoke checkpoint
- Code quality, health check → invoke health
