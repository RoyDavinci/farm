#!/usr/bin/env bash
# Restore drill for the test server: decrypts the newest nightly backup, restores it into a
# scratch database (zuru_restore_check), compares a few row counts with the live database and
# removes the scratch copy. The live database is only read.
# Usage: ./deploy/restore-check.sh
set -euo pipefail
cd "$(dirname "$0")/.."
source deploy/aws-test.env
SSH=(ssh -i ~/.ssh/zuru-test.pem -o ConnectTimeout=15 "ubuntu@$PUBLIC_IP")
"${SSH[@]}" 'cd /opt/zuru && docker compose exec -T backup bash -s' <<'REMOTE'
set -euo pipefail
latest=$(ls -1t /backups/ahia-*.dump.enc 2>/dev/null | head -1 || true)
[ -n "$latest" ] || { echo "No backup yet."; exit 1; }
echo "▸ Newest backup: $latest ($(stat -c %s "$latest") bytes, $(date -u -r "$latest" +%FT%TZ))"
scratch=zuru_restore_check
psql -qtAc "DROP DATABASE IF EXISTS $scratch" postgres
psql -qtAc "CREATE DATABASE $scratch" postgres
openssl enc -d -aes-256-cbc -pbkdf2 -iter 200000 -pass env:BACKUP_PASSPHRASE -in "$latest" \
  | pg_restore --no-owner --dbname="$scratch"
for t in users listings bookings ledger; do
  live=$(psql -qtAc "SELECT count(*) FROM $t")
  restored=$(psql -qtAc "SELECT count(*) FROM $t" "$scratch")
  echo "  $t: restored $restored (live now $live)"
done
psql -qtAc "DROP DATABASE $scratch" postgres
echo "✓ Restore worked."
REMOTE
