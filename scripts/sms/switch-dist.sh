#!/usr/bin/env bash
# Runs ON the server. Unpacks a prebuilt dist into the live release dir, starts it
# on a preview port, checks it, then switches ai-platform to it; rolls back on failure.
#   bash switch-dist.sh <dist-name> <tarball>
set -Eeuo pipefail
dist=${1:?dist}; tarball=${2:?tarball}
[[ "$dist" =~ ^\.next-rel-[0-9a-f]{7,40}$ ]]
exec 9>/var/lock/aifekr-production-deploy.lock; flock -n 9
field(){ pm2 jlist | node -e "let s='';process.stdin.on('data',d=>s+=d).on('end',()=>{const p=JSON.parse(s).find(x=>x.name==='ai-platform');process.stdout.write(String($1))})"; }
dir=$(field 'p.pm2_env.pm_cwd'); old=$(field '(p.pm2_env.env&&p.pm2_env.env.NEXT_DIST_DIR)||p.pm2_env.NEXT_DIST_DIR')
echo "live: $dir $old -> $dist"
test -d "$dir/$old"; test ! -e "$dir/$dist"
cd "$dir"
mkdir "$dist"; tar -xzf "$tarball" -C "$dist"
# Reuse the live dist's dependency links exactly (patched next, release-pinned Prisma client).
rm -rf "$dist/node_modules"; cp -a "$old/node_modules" "$dist/node_modules"
while read -r name; do test -e "$dist/node_modules/$name" || { echo "missing dependency link $name"; rm -rf "$dist"; exit 1; }; done < <(grep -rhoE '"(@[a-z0-9._-]+/)?[a-z0-9._-]+-[0-9a-f]{16}"' "$dist/server" --include='*.js' | tr -d '"' | sort -u)
healthy(){ for i in $(seq 1 60); do curl -fsS "http://127.0.0.1:$1/api/health" 2>/dev/null | grep -q '"status":"ok"' && return 0; sleep 1; done; return 1; }
pm2 delete aifekr-sms-preview >/dev/null 2>&1 || true
NEXT_DIST_DIR="$dist" pm2 start npm --name aifekr-sms-preview --cwd "$dir" -- start -- -H 127.0.0.1 -p 3047 >/dev/null
healthy 3047 || { pm2 delete aifekr-sms-preview >/dev/null; echo PREVIEW_UNHEALTHY; exit 1; }
for path in / /login /plans /credits; do code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:3047$path"); echo "preview $path $code"; [[ "$code" =~ ^(200|307|308)$ ]] || { pm2 delete aifekr-sms-preview >/dev/null; echo PREVIEW_BAD; exit 1; }; done
code=$(curl -s -o /dev/null -w '%{http_code}' "http://127.0.0.1:3047/api/cron/plan-expiry-sms"); echo "preview cron unauth $code"; [ "$code" = 401 ]
pm2 delete aifekr-sms-preview >/dev/null
rollback(){ echo ROLLING_BACK; pm2 delete ai-platform >/dev/null 2>&1 || true; NEXT_DIST_DIR="$old" pm2 start npm --name ai-platform --cwd "$dir" -- start -- -H 127.0.0.1 -p 3000 >/dev/null; pm2 save >/dev/null; }
trap rollback ERR
pm2 delete ai-platform >/dev/null
NEXT_DIST_DIR="$dist" pm2 start npm --name ai-platform --cwd "$dir" -- start -- -H 127.0.0.1 -p 3000 >/dev/null
healthy 3000
trap - ERR
pm2 save >/dev/null
echo "$dist" | sed 's/.next-rel-//' > "$dist/RELEASE_COMMIT"
echo "SWITCH_OK (rollback: NEXT_DIST_DIR=$old)"
