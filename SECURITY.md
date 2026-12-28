# Security

## Reporting a vulnerability

Please report security issues privately through GitHub's **"Report a vulnerability"**
(Security → Advisories) on this repository, rather than opening a public issue.

## No telemetry

This software contains **no telemetry or phone-home code**, and no analytics unless an
admin turns on the optional first-party Umami support in /settings-admin (off on a fresh
install; it loads `/stats.js` from the site's own origin, which the operator's proxy
forwards to an Umami they run). A self-hosted instance never contacts the project or any
third party. Nothing about your deployment,
your users, or their data leaves your server.

## Content-Security-Policy

`src/proxy.ts` gives every page a fresh nonce and a policy built in
`src/lib/csp/policy.ts`: scripts run only with that nonce (`'strict-dynamic'`
carries the trust to the chunks they load), no plugins, no framing, forms only to
the app and the OIDC issuer's origin. `CSP_MODE` sets the mode: `report`
(the default, `Content-Security-Policy-Report-Only`), `enforce` or `off`.
Browsers post violations to `/api/csp-report`, which logs one short line per
violation (`[csp] ...`, URLs without query strings) and stores nothing. Start a
new deployment in `report`, walk through the app, and switch to `enforce` when
the log stays quiet.

Do not let a reverse proxy set `Content-Security-Policy` on the routes that serve
the app's pages. A proxy that sets the header replaces the app's policy, and the
browser sees one policy only. Traefik's `headers` middleware
(`contentSecurityPolicy`) works this way, so in `enforce` the nonce policy is gone
without a trace and only the proxy's directives remain. `report` mode hides the
problem, because `Content-Security-Policy-Report-Only` is a different header and
passes through.
The app's policy already carries `frame-ancestors 'none'`, `base-uri 'self'` and
`object-src 'none'`. The app sets no policy on `/_next/static/*` or `/api/*`, so
a proxy may keep its own header on routes that serve only those. The exception
is `/api/media` (uploaded images) and `/api/avatar` (generated SVGs): they carry
`default-src 'none'; ... sandbox` and `X-Content-Type-Options: nosniff`, so a
file opened on its own runs no script on the app's origin, and
`Cross-Origin-Resource-Policy: same-site`, so another site cannot embed it. The
static files under `/uploads` get the same headers. After a change,
check a page with `curl -sI`: it must show exactly one policy, the one with
`'nonce-'`.

Images come from the app only (`img-src 'self' data: blob:`). The wiki editor
takes images uploaded through the app and refuses an address on another origin.

## API requests

`src/proxy.ts` guards every request under `/api`:

- A request with the session cookie that writes (POST, PUT, PATCH, DELETE) is
  refused when `Origin` names another host or `Sec-Fetch-Site` says
  `cross-site` or `same-site` (403 `crossSiteRequest`). SameSite=Lax alone lets
  sibling subdomains through. Auth.js's own routes check their CSRF token.
- A bearer token (what an MCP client holds for its user) reaches only the
  calls listed in `src/lib/auth/bearer-routes.ts`, the ones the MCP server
  makes (403 `bearerRouteForbidden` otherwise). It is never admin, and the
  account, sign-in history, deleting a campaign and emptying the trash for
  good take the browser session only.
- The rate limit (300 a minute) counts per signed-in user, per IP for
  visitors, and per token for the MCP server on the loopback. A reverse
  proxy's per-IP limit stays the outer floor.

An app session lives at most 30 days from sign-in. With Keycloak, the jwt
callback refreshes the session's refresh token at most every 5 minutes and ends
the app session when Keycloak refuses it (user disabled or deleted, session
ended) or its refresh token has expired. The provider's session idle time and
maximum are therefore set to the app's (24 hours without use, 30 days), so that
a token expires only when the session would end anyway:
`src/lib/auth/session-check.ts`.

## Dependency advisories

The runtime-exposed dependencies are kept patched:

| Package | Status |
|---------|--------|
| `next` | tracked to the latest 16.x patch (16.4.6 on 2026-11-11: RCE in image optimization and `use cache`, Server Actions DoS) |
| `@auth/core` | pinned to a patched release via `overrides` |
| `sharp` | pinned `>= 0.35.x` via `overrides` (libvips fixes) |
| `dompurify` | pinned to a patched release via `overrides` (wiki HTML sanitization) |

The test gate (`deploy/test.sh`) runs `npm audit --omit=dev --audit-level=high` for the
app and the MCP server and fails on a high or critical advisory in a runtime dependency.
A plain `npm audit` (dev dependencies included) can still list advisories in build and
dev tooling such as `esbuild` (via `drizzle-kit`), `@babel/core` or `postcss`. Those run
on a trusted machine at build or migration time and are never reachable from the running
server; forcing their "fixes" can downgrade the toolchain to broken versions.

Run the audit yourself before deploying and make your own risk decision.
