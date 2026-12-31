# The API in plain English

A read-only JSON API over the same data the site shows. No key, no sign-in. The exact contract is [api/openapi.yaml](api/openapi.yaml); a test checks real responses against it, so the two can't drift apart.

| Address | Gives you |
|---|---|
| `GET /api/v1/games` | A season's games in kickoff order. Filters: `season`, `week`, `team`, `status` |
| `GET /api/v1/games/{id}` | One game |
| `GET /api/health` | Is the app up, does the database answer, when did scores last load |

## Try it
With the site running (`npm run dev`). In PowerShell, type `curl.exe`: plain `curl` is a different command there.
```
curl.exe -i "http://localhost:3000/api/v1/games?season=2026&week=17&limit=2"
curl.exe -i "http://localhost:3000/api/v1/games?week=99"
```
`-i` shows the status code and headers above the JSON.

## Ideas worth knowing
- **Pages.** A list answers with at most `limit` games (25 unless you ask, 100 at most). If `meta.nextCursor` isn't null, send it back as `cursor` for the next page, with the same filters.
- **"Has it changed?"** Every answer has an `ETag`, a fingerprint of its content. Send it back as `If-None-Match`: if nothing changed you get `304` and no body.
- **Errors** all look alike (RFC 9457): `status`, `title`, `detail`, `requestId`, and for a 400 also `errors`, naming each bad parameter.
- **Versions.** `v1` may gain fields, so ignore ones you don't know. Anything that would break you becomes `/v2`.

| Status | Means |
|---|---|
| 200 / 304 | Here it is / your copy is still current |
| 400 | A parameter is wrong or unknown |
| 404 | No such game |
| 405 | The API is read-only |
| 429 | Over 60 requests in a minute; wait `Retry-After` seconds |
| 500 / 503 | Our bug / the database isn't answering |

## How fresh is it?
Answers are saved for a short while. When the score worker changes a game, it calls a private endpoint that drops every saved copy containing that game. If that call fails, copies expire by themselves: about 30 seconds during a game, a minute or so for other lists, 5 minutes for a finished game. A filtered list such as `?status=final` picks up a game that newly matches only when it expires.

To switch the call on locally, put the same `REVALIDATE_SECRET` (32 characters or more) in `apps/web/.env.local` and `workers/ingest/.dev.vars`, and `WEB_URL=http://localhost:3000` in the second. Restart both.

## Troubleshooting
Every response carries `X-Request-Id`. Search the server log for it.

| Log event | Meaning |
|---|---|
| `api.request` | One line per call: route, status, duration, and whether our cache answered (`hit`, `miss`, `none`) |
| `api.unavailable` | The database read behind a 503 failed; `cause` says why |
| `api.unhandled` | A bug: the error behind a 500 |
| `health.database_unreachable`, `health.ingest_stale` | Why health isn't `ok` |
| `revalidate.unauthorized` | The worker's secret doesn't match the site's |
| `revalidate.not_configured` | The site has no `REVALIDATE_SECRET` (or one under 32 characters) |
| `revalidate.failed` (worker log) | The worker couldn't reach the site; scores are stored all the same |
