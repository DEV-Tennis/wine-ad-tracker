#!/bin/bash
# Publish the Wine Ad Tracker data to the live site (Supabase) and push app changes to GitHub (Vercel deploys from main).
# Runs on Brendan's Mac. The Supabase service key is read from ~/.config/wine-ad-tracker/env (outside every shared folder,
# never committed). Usage:
#   bash publish.sh --dry-run   export + check only; no network writes, no git push
#   bash publish.sh --live      export, load rows + new images into Supabase, then commit/push any app changes
#   bash publish.sh --data      like --live but never touches git (safe for unattended runs)
set -euo pipefail
MODE="${1:---dry-run}"
HERE="$(cd "$(dirname "$0")" && pwd)"
APP="$(dirname "$HERE")"
PROJECT="$(dirname "$APP")"
ENVFILE="$HOME/.config/wine-ad-tracker/env"
MERGED="$PROJECT/merged.json"

echo "== 1. Export merged data from imports/ =="
python3 "$HERE/export_merged.py" "$PROJECT" "$MERGED"
python3 - "$MERGED" <<'PY'
import json,sys
m=json.load(open(sys.argv[1]))
ads=m['ads']
print('ads',len(ads),'| graded',sum(1 for a in ads if a.get('ai_grade')),'| with images',sum(1 for a in ads if a.get('creative_files')),'| tags in taxonomy',len(m['tag_taxonomy']))
bad=[a['id'] for a in ads if not a.get('brand')]
if bad: sys.exit('ads without a brand: %d' % len(bad))
PY
if [ "$MODE" != "--live" ] && [ "$MODE" != "--data" ]; then
  echo "Dry run finished. Nothing was sent to Supabase or GitHub."; exit 0
fi

echo "== 2. Load into Supabase =="
[ -f "$ENVFILE" ] || { echo "Missing $ENVFILE (see setup steps)"; exit 1; }
set -a; . "$ENVFILE"; set +a
: "${SUPABASE_URL:?}"; : "${SUPABASE_SERVICE_KEY:?}"
python3 "$HERE/load_to_supabase.py" "$MERGED" "$PROJECT"

if [ "$MODE" = "--data" ]; then echo "Data loaded (git skipped)."; exit 0; fi
echo "== 3. Commit and push app changes (if any) =="
cd "$APP"
if [ -n "$(git status --porcelain)" ]; then
  git add -A
  git commit -m "Update tracker app and scripts"
  git push origin main
  echo "Pushed to GitHub; Vercel will deploy."
else
  echo "No app changes to push."
fi
echo "Publish finished."
