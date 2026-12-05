# Deployment

The intended deployment target is **Portainer**, importing `docker-compose.yml`
as a Stack, but the same compose file works with plain `docker compose` too.

## Dockerfile (`Dockerfile`) — multi-stage build

```
base     FROM node:22-alpine
           + apk add openssl                (Prisma's query engine needs it on musl)
           + npm install -g pnpm@11.10.0    (see "Corepack" note below)

deps     copies only package.json/pnpm-lock.yaml files, runs
           `pnpm install --frozen-lockfile` — cached across builds as long as
           dependencies don't change.

build    copies the full source, runs `prisma generate`, then the four-package
           build chain in dependency order:
           shared → connectors → web → server

runtime  FROM base (fresh, small image)
           installs prod-only deps (`pnpm install --prod --frozen-lockfile`)
           copies: apps/server/{dist,public,prisma,generated},
                    packages/{shared,connectors}/dist
           WORKDIR apps/server ; EXPOSE 8080
           CMD: prisma db push --skip-generate --accept-data-loss && node dist/index.js
```

**Why `npm install -g pnpm` instead of Corepack:** Corepack's
fetch-then-verify-signature activation flow repeatedly failed inside Docker
builds (`Cannot find matching keyid`, later a full activation failure) even
after upgrading Corepack itself. Installing pnpm as a plain global npm package
sidesteps that verification path. See `CHANGELOG.md` 1.0.0 for the full
debugging trail if this needs revisiting.

**Why `prisma db push` and not `prisma migrate deploy`:** no migration history
is checked into the repo yet (`apps/server/prisma/migrations/` doesn't exist).
`db push --accept-data-loss` syncs the live schema to `schema.prisma` directly
on every container start, without a migration audit trail, and can drop data
if a change is genuinely destructive. This is a known, explicitly-flagged gap
— see [Development → Known gaps](09-Development.md#known-gaps) for what
switching to real migrations involves.

**Build script requirement:** `pnpm-workspace.yaml` sets
`dangerouslyAllowAllBuilds: true` — pnpm 10+ blocks dependency
postinstall/build scripts (Prisma's query-engine download, esbuild's binary
fetch) by default unless approved via an interactive `pnpm approve-builds`
prompt, which can't run in a non-interactive Docker build. This flag is judged
acceptable for a private, self-hosted, single-operator deployment; a tighter
explicit `allowBuilds:` allowlist would be more conservative.

## docker-compose.yml — the Portainer stack

```yaml
services:
  mcp-server:
    build: .
    ports: ["8084:8080"]
    environment: { DATABASE_URL, APP_ENCRYPTION_KEY, SESSION_SECRET,
                    ADMIN_USERNAME, ADMIN_EMAIL, ADMIN_PASSWORD,
                    PORT: 8080, NODE_ENV: production,
                    TRUST_PROXY, PUBLIC_BASE_URL }
    depends_on: { postgres: { condition: service_healthy } }
    restart: unless-stopped
  postgres:
    image: postgres:16-alpine
    environment: { POSTGRES_USER: mcp, POSTGRES_PASSWORD, POSTGRES_DB: mcp }
    volumes: ["pgdata:/var/lib/postgresql/data"]
    healthcheck: pg_isready -U mcp -d mcp
    restart: unless-stopped
volumes: { pgdata }
```

- The app doesn't start until Postgres reports healthy (`depends_on:
  condition: service_healthy`).
- `pgdata` is a named volume — this is what makes users/connections/tokens/
  logs survive a redeploy or image update. **Never remove this volume** without
  intending to lose all server state.
- Host port `8084` maps to the container's `8080` in the checked-in compose
  file; change the left side of `ports` (or route through a reverse proxy) as
  needed for your environment.

## Environment variables

Validated at startup by `apps/server/src/env.ts` (Zod) — **the process
refuses to start** if any required var is missing or malformed, rather than
booting into a broken state.

| Var | Required | Validation | Purpose |
|---|---|---|---|
| `DATABASE_URL` | yes | non-empty string | Postgres connection string |
| `APP_ENCRYPTION_KEY` | yes | exactly 64 hex chars (32 bytes) | AES-256-GCM key for encrypted credentials — generate with `openssl rand -hex 32` |
| `SESSION_SECRET` | yes | min 16 chars | `express-session` signing secret |
| `ADMIN_USERNAME` | no | default `"admin"` | bootstrap admin username (first run only) |
| `ADMIN_EMAIL` | no | default `"admin@example.com"`, must be a valid email | bootstrap admin email |
| `ADMIN_PASSWORD` | yes | min 8 chars | bootstrap admin password (first run only — see below) |
| `PUBLIC_BASE_URL` | yes | valid absolute URL, trailing slash stripped | this server's own externally-reachable origin; required for OAuth discovery metadata and the `iss` parameter |
| `PORT` | no | positive int, default `8080` | HTTP listen port |
| `NODE_ENV` | no | `development`\|`production`\|`test`, default `production` | standard Node env flag |
| `TRUST_PROXY` | no | `"true"`/anything else → boolean, default `false` | see below |
| `LOG_LEVEL` | no | `debug`\|`info`\|`warn`\|`error`, default `info` | how much the server logs; see [Logging](#logging) |

### `ADMIN_USERNAME`/`ADMIN_PASSWORD` — first run only

`auth/bootstrap.ts` checks `prisma.user.count()` on every startup; the admin
account is only seeded if the table is **empty**. Changing `ADMIN_PASSWORD` in
the environment after the first successful boot has **no effect** — the
account already exists. To change the bootstrap admin's password after the
fact, use the Web UI's Profile page (or another admin's **Users → Reset
password**), not the env var.

### `TRUST_PROXY`

Set this to `true` **only if and once** this server sits behind a
TLS-terminating reverse proxy (nginx, Caddy, Traefik, etc.) that forwards
`X-Forwarded-*` headers. It does two things: sets Express's `trust proxy`
setting, and — critically — flips the session cookie's `Secure` flag on (see
[Security → Sessions](06-Security.md#sessions-authsessionts)). Leaving it
`false` while actually running behind TLS is safe but suboptimal (cookie sent
unencrypted-flagged, though still over HTTPS in that scenario since the proxy
handles TLS termination); setting it `true` **without** a real HTTPS front end
means the browser will refuse to store the session cookie at all, and nobody
will be able to stay logged in past the login request itself.

### `PUBLIC_BASE_URL`

Must be this server's real, externally-reachable origin (e.g.
`https://mcp.example.com`), no trailing slash, no path. Used to build every
OAuth discovery URL and the `iss` parameter in the authorization response —
if this doesn't match what MCP clients actually reach the server at, OAuth
discovery and the `iss` check some clients perform will fail. Not used by the
static-token (Claude Code CLI) path at all.

## Logging

The server writes one line per event to stdout/stderr (`docker logs`, or the
container's log in Portainer), and keeps the last 500 lines in memory for the
Web UI's **Activity → Server Log** (admins only; `GET /api/logs/server`). The
in-memory copy starts empty after a restart. Lines look like:

```
2026-12-05T18:04:11.201Z WARN  [health] (Family Tree) Health check failed: Family Tree unreachable at https://tree.example.com (ECONNREFUSED 10.0.0.5:443: nothing is accepting connections there. Is the app running, and is the port in the base URL right?) app="Family Tree" baseUrl=https://tree.example.com ms=12 source=test
```

What's logged (`apps/server/src/logging/logger.ts`):

| Scope | Level | When |
|---|---|---|
| `server` | info / error | startup; unhandled rejections and uncaught exceptions |
| `health` | warn / info | a failed health check, and the recovery. Dashboard and Connections-page checks only log when the result changes, so polling doesn't flood the log; **Test now** always logs |
| `upstream` | warn | a connector's request to its app got no response (with the network cause), or a 401, 403 or 5xx. During a health check these drop to debug, since the `health` line carries the same cause |
| `upstream` | info | any other 4xx (e.g. a 404 for a wrong id, a 422 validation error) |
| `upstream` | debug | every successful request (method, URL without query string, status, duration) |
| `tool` / `prompt` | warn | a failed tool or prompt call (the same text as the Activity log) |

Each entry carries the connection it was for (via `AsyncLocalStorage`, set
around tool calls, prompt calls and health checks). Query strings are never
logged, since searches can contain people's names; nor are tokens, credentials
or tool arguments.

### Upstream request errors

Connector clients send every request through `upstreamJson()`
(`packages/connectors/src/http.ts`), which:
- applies a 30-second timeout (`UPSTREAM_TIMEOUT_MS`);
- turns Node's opaque `TypeError: fetch failed` into the real cause (DNS
  `ENOTFOUND`, `ECONNREFUSED`, `ECONNRESET`, TLS certificate errors, timeouts)
  plus a hint, e.g. "Family Tree unreachable at https://… (ENOTFOUND …: the
  host name doesn't resolve from the MCP server…)";
- treats a 2xx response that isn't JSON (a login or proxy page) as a wrong base
  URL, and shortens an HTML error page to its title.

The same message reaches the connection's health detail, the tool result
Claude sees, the Activity log, and the server log.

## Startup sequence

1. `bootstrapAdmin()` — seed the initial admin if the `users` table is empty.
2. Express app assembled (see [Architecture → Request
   routing](01-Architecture.md#request-routing-appsserversrcindexts)).
3. `app.listen(PORT)`.

Any failure during this sequence (bad env, DB unreachable) logs `"Fatal
startup error:"` and calls `process.exit(1)` — the container will show as
crashed/restarting rather than serving a broken app, which is what
`docker-compose.yml`'s `restart: unless-stopped` will keep retrying.

## Reverse proxy / TLS

This server never terminates TLS itself. Put it behind your existing reverse
proxy for HTTPS + hostname routing, forward to the container's port, and set
`TRUST_PROXY=true` once that's in place. `/health` (unauthenticated, no DB
check) is suitable as the proxy's upstream health check.

## Verifying a deployment end-to-end

The manual smoke test. Run it after any deployment change, and in full
against a new Portainer stack.

1. **Stack up:** `docker compose up -d`; the UI loads, `/health` returns
   `{ ok: true }`, and Postgres data survives a container restart.
2. **Users & roles:** log in as the bootstrap admin; create a second admin
   and a member. Confirm the member is forced to change their password on
   first login, sees only Overview, Activity, Testing Playground and Profile
   in the sidebar, and gets `403` calling an admin `/api` route directly.
   Disable a user and confirm they can no longer log in.
3. **Connection:** as admin, add a connection with real API credentials; on
   its **Overview** tab, **Test now** succeeds, and the main Overview page
   shows it Healthy.
4. **Token + client:** create an MCP token and connect a client, e.g.
   `claude mcp add --transport http geektastic https://<host>/mcp --header "Authorization: Bearer <token>"`;
   list tools and confirm the connection's tools appear.
5. **Tool call:** invoke a tool (e.g. `gr_search_statblocks`); check the
   result, a matching entry on the **Activity** page, and the call under
   **Recent calls** in that tool's side panel.
6. **Toggle:** turn the tool off on the connection's **Tools** tab; confirm
   it disappears from the client's tool list.
7. **Playground:** run the same tool from the **Testing Playground**; confirm
   an identical result and a new Activity entry.
8. **Portainer:** import `docker-compose.yml` as a Stack, set the env vars,
   deploy, and repeat steps 1–4 on the deployed instance.

`scripts/verify-oauth.sh
<host> <admin-username> <admin-password>` automates a curl-based walk through
the full OAuth flow (DCR → authorize → consent → token exchange → `/mcp` call
→ refresh rotation) against a real running deployment, useful for sanity-
checking the OAuth path without a real Claude.ai account.
