# Accessibility

Target: **WCAG 2.2 AA**.

## In place (M0)
- Team badges pick black or white text by WCAG contrast; a test checks every team color in `supabase/seed.sql` reaches at least 4.5:1 (`apps/web/src/lib/color.test.ts`).
- Badges are decorative (`aria-hidden`); the team's full name is always next to them as text.
- Page structure uses real headings (h1 → h2 conference → h3 division) and lists.
- Light and dark mode follow the system setting.

## Planned
Skip link, visible focus on every control, keyboard-only walkthrough, `aria-live` announcements for score changes, axe checks in Playwright on every page, Lighthouse accessibility ≥ 95.

## Known gaps
No automated accessibility checks run in CI yet (arrive with Playwright).
