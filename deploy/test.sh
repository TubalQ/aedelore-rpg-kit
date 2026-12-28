#!/usr/bin/env bash
# The test gate: run it before you build or deploy. Stops at the first failure.
#   1. type check of the app with its tests, and of the MCP server's tests
#   2. ESLint for the app and the MCP server: an error fails the gate, a warning
#      does not
#   3. known vulnerabilities (npm audit) in the app's and the MCP server's
#      production dependencies: high or critical fails the gate. When npm cannot
#      reach its database this is only a warning.
#   4. the migrations against an empty database, and that schema.ts and drizzle/
#      agree
#   5. the app's tests, the database tests (*.db.test.ts) included, against a
#      throwaway Postgres started here and removed afterwards. No real database
#      is touched.
#   6. the MCP server's tests
# Needs node_modules in the repo and in mcp/ (npm ci), and Docker or Podman.
#   TEST_DB_PORT   the local port for the throwaway Postgres (default 55433)
#   CONTAINER_CLI  docker or podman (default: whichever is installed)
set -euo pipefail
cd "$(dirname "$(readlink -f "$0")")/.."

CLI="${CONTAINER_CLI:-$(command -v podman >/dev/null && echo podman || echo docker)}"
PG_NAME=rpg-kit-testdb
PG_PORT="${TEST_DB_PORT:-55433}"
PG_PW=$(openssl rand -hex 16)
URL="postgres://postgres:$PG_PW@127.0.0.1:$PG_PORT/postgres"

cleanup() { "$CLI" rm -f -v "$PG_NAME" >/dev/null 2>&1 || true; }
trap cleanup EXIT
cleanup

# The database starts first, so that it is up by the time the type check, lint
# and audit are done.
echo ">> starting a throwaway Postgres for the database tests..."
"$CLI" run -d --rm --name "$PG_NAME" -e POSTGRES_PASSWORD="$PG_PW" \
  -p "127.0.0.1:$PG_PORT:5432" docker.io/library/postgres:18-alpine >/dev/null

# The type check of the tests needs more memory than Node's default on a small
# machine.
TSC_HEAP=--max-old-space-size=3072

# tsconfig.test.json is tsconfig.json with the tests. The tests stand outside
# tsconfig.json and mcp/tsconfig.json (the build leaves them out), and vitest and
# tsx strip the types without checking them, so this is the only check of them.
echo ">> type check of the app and the tests..."
NODE_OPTIONS=$TSC_HEAP npx tsc -p tsconfig.test.json --noEmit
(cd mcp && NODE_OPTIONS=$TSC_HEAP npx tsc -p tsconfig.test.json --noEmit)

echo ">> lint..."
npx eslint

# audit <dir> <name>: npm audit in the directory, read as JSON so that a network
# failure (no report) differs from a report with vulnerabilities. Only the
# dependencies that run in production count (--omit=dev).
audit() {
  local dir="$1" name="$2" report
  report=$(cd "$dir" && npm audit --omit=dev --audit-level=high --json --fetch-timeout=30000 --fetch-retries=1 2>/dev/null) || true
  node -e '
    const where = process.argv[1];
    let r = null;
    try { r = JSON.parse(require("fs").readFileSync(0, "utf8")); } catch { r = null; }
    const n = r && r.metadata && r.metadata.vulnerabilities;
    if (!n || typeof n.high !== "number" || typeof n.critical !== "number") {
      const why = (r && r.message) || "no report from npm";
      console.error(`>> warning: npm audit for ${where} could not run (${why}); the gate goes on without it`);
      process.exit(0);
    }
    if (n.high + n.critical === 0) {
      console.log(`>> npm audit ${where}: nothing high or critical`);
      process.exit(0);
    }
    console.error(`!! npm audit ${where}: ${n.critical} critical and ${n.high} high in production dependencies:`);
    for (const v of Object.values(r.vulnerabilities || {})) {
      if (v.severity !== "high" && v.severity !== "critical") continue;
      const via = (v.via || []).map((x) => (typeof x === "string" ? `via ${x}` : `${x.title} ${x.url}`)).join("; ");
      console.error(`   ${v.name} ${v.range} (${v.severity}): ${via}`);
    }
    console.error("   update the dependency and commit package-lock.json (npm audit --omit=dev shows how)");
    process.exit(1);
  ' "$name" <<<"$report"
}

echo ">> known vulnerabilities in the dependencies..."
audit . app
audit mcp "MCP server"

echo ">> waiting for Postgres..."
# A new Postgres container starts twice (initdb, then for real).
for _ in $(seq 1 60); do
  if [[ "$("$CLI" logs "$PG_NAME" 2>&1 | grep -c 'ready to accept connections')" -ge 2 ]]; then break; fi
  sleep 1
done
# The same migration script an installation runs (npm run db:migrate).
DATABASE_URL="$URL" node scripts/migrate.mjs

# schema.ts and drizzle/ must not drift apart: if drizzle-kit generates a new
# migration, a schema change has no migration. drizzle/ is saved first and put
# back exactly afterwards, so uncommitted migrations stay as they are.
echo ">> checking that schema.ts and drizzle/ agree..."
DRIFT_SAVE=$(mktemp -d)
cp -a drizzle "$DRIFT_SAVE/"
DRIFT_OUT=$(npx drizzle-kit generate --name drift_check 2>&1) || true
DRIFT=0
diff -rq "$DRIFT_SAVE/drizzle" drizzle >/dev/null || DRIFT=1
rm -rf drizzle && cp -a "$DRIFT_SAVE/drizzle" drizzle && rm -rf "$DRIFT_SAVE"
if (( DRIFT )); then
  echo "!! schema.ts has changes without a migration in drizzle/. Run npm run db:generate and commit." >&2
  echo "$DRIFT_OUT" | tail -5 >&2
  exit 1
fi

echo ">> the app's tests..."
TEST_DATABASE_URL="$URL" npx vitest run --reporter=dot

echo ">> the MCP server's tests..."
(cd mcp && npm test --silent)

echo ">> the tests passed"
