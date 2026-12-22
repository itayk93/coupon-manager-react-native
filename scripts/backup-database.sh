#!/bin/bash
# Daily encrypted database backup, run by launchd on the owner's Mac.
#
#   scripts/backup-database.sh            make a backup
#   scripts/backup-database.sh decrypt FILE > dump.pgc    then: pg_restore
#
# The connection string is read from .env.supabase.local on every run, so a
# rotated database password needs no change here. The encryption key lives in
# the macOS Keychain (service: coupon-master-backup) and is never written to
# disk. Keeps 14 daily backups and the first backup of each of 3 months;
# the privacy policy promises that period, so change both together.
set -euo pipefail
umask 077
export PATH="/opt/homebrew/opt/postgresql@17/bin:/opt/homebrew/bin:/usr/bin:/bin"
root="$(cd "$(dirname "$0")/.." && pwd)"
dir="${COUPON_BACKUP_DIR:-$HOME/CouponMasterBackups}"
BACKUP_KEY="$(security find-generic-password -s coupon-master-backup -w)"
export BACKUP_KEY
cipher=(openssl enc -aes-256-cbc -pbkdf2 -iter 600000 -pass env:BACKUP_KEY)

if [[ "${1:-}" == decrypt ]]; then exec "${cipher[@]}" -d -in "$2"; fi

fail() {
  echo "$(date '+%F %T') FAILED" >> "$dir/backup.log"
  osascript -e 'display notification "הגיבוי היומי נכשל. פרטים בקובץ backup.log" with title "קופון מאסטר"' || true
}
mkdir -p "$dir/daily" "$dir/monthly"
trap fail ERR

# Hand the credentials to pg_dump through the environment, not its arguments.
# (macOS ships bash 3.2, which cannot parse a heredoc inside $(...).)
read -r -d '' parse_url <<'PY' || true
import re, shlex, sys
from urllib.parse import unquote, urlsplit
line = next(l for l in open(sys.argv[1]) if l.startswith('DATABASE_URL='))
url = re.sub(r'^postgres(ql)?(\+\w+)?://', 'postgresql://', line.split('=', 1)[1].strip().strip('"\''))
p = urlsplit(url)
for k, v in dict(PGHOST=p.hostname, PGPORT=p.port or 5432, PGUSER=unquote(p.username),
                 PGPASSWORD=unquote(p.password), PGDATABASE=p.path.lstrip('/'), PGSSLMODE='require').items():
    print(f'export {k}={shlex.quote(str(v))}')
PY
connection="$(python3 -c "$parse_url" "$root/.env.supabase.local")"
eval "$connection"
export PGCONNECT_TIMEOUT=30

name="coupon-$(date +%F).pgc.enc"
tmp="$dir/daily/.$name.partial"
pg_dump -Fc --schema=public --schema=auth --schema=storage --schema=supabase_migrations | "${cipher[@]}" -out "$tmp"

# A file that cannot be opened again is not a backup.
# pg_restore stops after the index, so the rest is drained: that decrypts it all.
tables="$("${cipher[@]}" -d -in "$tmp" | { pg_restore -l; cat >/dev/null; } | grep -c 'TABLE DATA public')"
[[ "$tables" -ge 30 ]] || { echo "only $tables tables" >> "$dir/backup.log"; false; }
mv "$tmp" "$dir/daily/$name"
month="$dir/monthly/coupon-$(date +%Y-%m).pgc.enc"
[[ -e "$month" ]] || cp "$dir/daily/$name" "$month"

prune() { ls -1 "$1" | grep '^coupon-.*\.enc$' | sort -r | tail -n +"$(($2 + 1))" | while read -r old; do rm -f "$1/$old"; done; }
prune "$dir/daily" 14
prune "$dir/monthly" 3
echo "$(date '+%F %T') ok $tables tables $(stat -f %z "$dir/daily/$name") bytes" >> "$dir/backup.log"
