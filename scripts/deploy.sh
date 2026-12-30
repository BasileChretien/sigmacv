#!/usr/bin/env bash
# SigmaCV redeploy — keeps the site up while it ships a new version.
#
# Replaces the old habit of `git pull && docker compose up -d --build`. That
# `--build` rebuilds the image and THEN recreates the single `app` container
# while Caddy has no backend, so every request during the swap gets a 502 /
# "server connection error" (exactly what an external reviewer hit mid-demo).
#
# This script instead:
#   1. pulls the latest code,
#   2. BUILDS the new image while the OLD container keeps serving (no downtime),
#   3. does a fast recreate to swap it in.
# Caddy's health-checked reverse_proxy (`health_uri` + `lb_try_duration`, see
# Caddyfile) then HOLDS and retries any request that lands during the few-second
# swap until the new container reports ready on /api/health — so the whole
# redeploy is invisible to visitors. The exception is a deploy that replaces the
# Caddy container itself (a new image or a changed variable): nothing answers for
# a few seconds then. The last line says which it was, or warns when the app or
# Caddy is not up at the end.
#
# Usage:
#   ./scripts/deploy.sh                              # self-hosted Postgres (docker-compose.yml)
#   ./scripts/deploy.sh -f docker-compose.prod.yml   # managed Postgres (Neon)
#   DEPLOY_SHA=<commit> ./scripts/deploy.sh          # that commit, not the newest
# Any arguments are passed straight through to `docker compose`.
#
# On sigmacv.org this also runs by itself: scripts/auto-deploy.sh (cron, every 15
# minutes) calls it with DEPLOY_SHA when main moves. Both take the lock below, so
# a hand-run deploy and an automatic one never build or swap at the same time,
# and both record the commit they shipped in .deploy-state/deployed.
set -euo pipefail
cd "$(dirname "$0")/.."

compose() { docker compose "$@"; }

STATE_DIR="${DEPLOY_STATE_DIR:-.deploy-state}"
mkdir -p "$STATE_DIR"
if command -v flock >/dev/null 2>&1; then
  exec 9>"$STATE_DIR/deploy.lock"
  if ! flock -w 1800 9; then
    echo "[deploy] Another deploy has held the lock for 30 minutes — giving up." >&2
    exit 1
  fi
else
  echo "[deploy] ⚠️  flock not found — not guarding against a deploy running at the same time." >&2
fi

if [ -n "${DEPLOY_SHA:-}" ]; then
  echo "[deploy] Moving to ${DEPLOY_SHA}…"
  git fetch --quiet origin
  git merge --ff-only "$DEPLOY_SHA"
else
  echo "[deploy] Pulling latest code…"
  git pull --ff-only
fi

echo "[deploy] Building the new app image (old container keeps serving)…"
compose "$@" build app

# Read before and after, to tell whether this deploy replaces the Caddy container.
caddy_before="$(compose "$@" ps -q caddy 2>/dev/null || true)"

echo "[deploy] Swapping in the new container (Caddy holds requests during the swap)…"
compose "$@" up -d

echo "[deploy] Waiting for the app to report healthy…"
cid="$(compose "$@" ps -q app 2>/dev/null || true)"
if [ -n "$cid" ]; then
  for _ in $(seq 1 60); do
    status="$(docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$cid" 2>/dev/null || echo none)"
    case "$status" in
      healthy | none) break ;; # ready, or no healthcheck defined → don't block
      *) sleep 2 ;;
    esac
  done
  echo "[deploy] App health: ${status:-unknown}"
fi

# Apply any Caddyfile change. Two separate traps here, and BOTH have bitten:
#
#   1. `up -d` does not reload Caddy when only the mounted config changed, so the
#      edits would never take effect. Hence the explicit reload below. (The app's
#      new IP after a recreate needs no reload — Docker DNS handles that.)
#
#   2. The mount is a SINGLE FILE (`./Caddyfile:/etc/caddy/Caddyfile:ro`), which
#      binds the *inode*. `git pull` replaces the file via rename — new inode —
#      so a long-running container still sees the PRE-pull file. Validating and
#      reloading `/etc/caddy/Caddyfile` from inside the container therefore
#      re-reads that stale copy and reports success: the deploy looks clean while
#      the edge keeps serving the old rules. That is exactly how the 405 method
#      allow-list (#361) shipped "deployed" but inactive, and it is the worse
#      failure of the two — it manufactures evidence that the change landed.
#
# So copy the host file in and validate + reload from THAT path. `docker cp` must
# target a non-mounted path, since the mount is read-only.
#
# Validate BEFORE touching the running Caddy. A failed `reload` is safe — it
# leaves the live instance on its old, working config — but blindly falling back
# to `--force-recreate` with a broken Caddyfile would crash-loop the edge and take
# the whole site down. So reload/recreate only once the config is known good; the
# recreate fallback then covers the narrow case where the config is valid but the
# admin reload API is unreachable (a recreate also re-resolves the mount, so it
# picks up the current file too). Errors stay visible (no stderr suppression).
echo "[deploy] Validating + reloading Caddy config…"
caddy_cid="$(compose "$@" ps -q caddy 2>/dev/null || true)"
if [ -z "$caddy_cid" ]; then
  echo "[deploy] ⚠️  No caddy container found — skipped the config reload." >&2
else
  docker cp Caddyfile "$caddy_cid:/tmp/Caddyfile.deploy"
  if compose "$@" exec -T caddy caddy validate --config /tmp/Caddyfile.deploy --adapter caddyfile; then
    compose "$@" exec -T caddy caddy reload --config /tmp/Caddyfile.deploy --adapter caddyfile \
      || compose "$@" up -d --force-recreate caddy
  else
    echo "[deploy] ⚠️  Caddyfile failed validation — left the running Caddy untouched. Fix it and re-run." >&2
    exit 1
  fi
fi

# The privacy notice says analytics never record which ORCID iD was previewed.
# The tracker scrubs /preview/<iD> client-side (src/lib/analytics/plausibleInit.ts);
# this removes any row that reached ClickHouse anyway (rows from before the scrub
# shipped, or a client that ran an old stub). Idempotent — a no-op once clean —
# so it runs on every deploy rather than as a step someone has to remember.
# Skipped, with a warning, when the analytics profile is not running here.
ch_cid="$(compose "$@" ps -q plausible_events_db 2>/dev/null || true)"
if [ -z "$ch_cid" ]; then
  echo "[deploy] ⚠️  No plausible_events_db container — skipped the /preview path purge (see docs/ANALYTICS.md)." >&2
else
  echo "[deploy] Purging any stored /preview/<iD> analytics paths…"
  for stmt in \
    "ALTER TABLE plausible_events_db.events_v2 DELETE WHERE pathname LIKE '/preview/%' AND pathname != '/preview/_'" \
    "ALTER TABLE plausible_events_db.sessions_v2 DELETE WHERE (entry_page LIKE '/preview/%' AND entry_page != '/preview/_') OR (exit_page LIKE '/preview/%' AND exit_page != '/preview/_')"; do
    compose "$@" exec -T plausible_events_db clickhouse-client --query "$stmt" \
      || echo "[deploy] ⚠️  purge statement failed (table names changed? see docs/ANALYTICS.md): $stmt" >&2
  done
fi

echo "[deploy] Pruning dangling images…"
docker image prune -f >/dev/null 2>&1 || true

git rev-parse HEAD >"$STATE_DIR/deployed"
caddy_after="$(compose "$@" ps -q caddy 2>/dev/null || true)"
if [ "${status:-unknown}" != healthy ]; then
  echo "[deploy] ⚠️  Deployed, but the app reports \"${status:-unknown}\", not \"healthy\" — check the site now." >&2
elif [ -z "$caddy_after" ]; then
  echo "[deploy] ⚠️  Deployed, but Caddy is not running, so nobody can reach the site." >&2
elif [ -z "$caddy_before" ]; then
  echo "[deploy] Done — Caddy was not running before this deploy; it is now. ✅"
elif [ "$caddy_before" = "$caddy_after" ]; then
  echo "[deploy] Done — the site stayed up throughout. ✅"
else
  echo "[deploy] Done — Caddy was restarted, so the site was unreachable for a few seconds. ✅"
fi
