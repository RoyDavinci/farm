#!/usr/bin/env bash
# Publishes an Android build on the landing page: the test server downloads the APK itself (from
# an Expo build link, or the latest finished preview build) into /opt/zuru/downloads/ahia.apk, so
# https://ahiamarketplace.com/android serves it directly and it never expires.
# Usage: ./deploy/publish-apk.sh [APK URL]
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/aws-test.env
SSH=(ssh -i ~/.ssh/zuru-test.pem -o ConnectTimeout=15 "ubuntu@$PUBLIC_IP")

URL="${1:-}"
VERSION=""
BUILT=""
if [ -z "$URL" ]; then
  echo "▸ Finding the latest finished Android preview build on Expo"
  INFO=$(cd apps/mobile && npx --yes eas-cli@latest build:list --platform android --buildProfile preview \
    --status finished --limit 1 --json --non-interactive 2>/dev/null)
  read -r URL VERSION BUILT < <(printf '%s' "$INFO" | python3 -c '
import json, sys
t = sys.stdin.read(); b = json.loads(t[t.find("["):])[0]
print(b["artifacts"]["applicationArchiveUrl"], b.get("appVersion") or "", (b.get("completedAt") or b.get("createdAt") or "")[:10])')
fi
case "$URL" in https://*.apk) ;; *) echo "Not an APK link: $URL" >&2; exit 1 ;; esac

echo "▸ Copying the APK to the server"
"${SSH[@]}" "set -e; mkdir -p /opt/zuru/downloads && cd /opt/zuru/downloads
  curl -fsSL --retry 3 -o ahia.apk.part '$URL'
  head -c 2 ahia.apk.part | grep -q PK || { echo 'Download is not an APK.' >&2; rm -f ahia.apk.part; exit 1; }
  mv ahia.apk.part ahia.apk
  size=\$(stat -c %s ahia.apk)
  printf '{\"version\":\"%s\",\"built\":\"%s\",\"bytes\":%s}\n' '$VERSION' '${BUILT:-$(date -u +%F)}' \"\$size\" > android.json
  echo \"  \$size bytes\""
echo "✓ https://${DOMAIN:-ahiamarketplace.com}/android now downloads this build."
