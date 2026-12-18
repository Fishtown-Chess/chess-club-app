## What

<!-- One or two sentences. Link the issue: Closes #NNN -->

## Why

<!-- The problem this solves. -->

## How to check it

<!-- Steps a reviewer or organizer can follow. Preview URL if the change is visible. -->

## Checklist

- [ ] Linked to an issue
- [ ] `pnpm check` passes locally (lint, typecheck, test, build)
- [ ] Rules changes come with Vitest tests
- [ ] Database changes come with a migration and pgTAP coverage for any new policy
- [ ] A screen this changes (`apps/web/src/routes`) follows the six rules under "App screens" in `design/design-system/README.md`
- [ ] Docs changed only where setup, commands or layout changed (behaviour belongs in code comments)
- [ ] Tests that couldn't run locally (pgTAP, edge function, Playwright) are named here, so a reviewer knows to watch CI
- [ ] No secrets in files; new ones are documented in CONTRIBUTING.md
