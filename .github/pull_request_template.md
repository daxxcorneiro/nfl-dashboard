## What and why
<!-- Two to four lines: what changed and the reason. Link the run folder or issue. -->

## How to try it
<!-- Exact commands and what you should see. -->

## Checklist
- [ ] `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` pass locally
- [ ] Tests added for each new behavior (ids from the design's test plan, e.g. PK2)
- [ ] Database changes are a migration; RLS policies have a "why" comment
- [ ] No secrets in code, logs or screenshots; new env vars added to `.env.example` (names only)
- [ ] Accessibility: keyboard works, visible focus, labels, contrast
- [ ] Diagnostics: failure path logs once with cause and request id
- [ ] Docs updated (README, docs/, CHANGELOG)

## Reviews
- Thufir (correctness, efficiency):
- Duncan (security, robustness):
