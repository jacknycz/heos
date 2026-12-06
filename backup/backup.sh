#!/bin/sh
# Dumps the HEOS database, uploads it to the backups bucket, and prunes old dumps.
#
# Required env (set on the Railway "backup" service):
#   DATABASE_URL            private-network URL of the Postgres service
#   BUCKET, ENDPOINT        the S3-compatible bucket and its endpoint
#   AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, AWS_REGION   bucket credentials
# Optional:
#   RETENTION_DAYS          how long to keep dumps (default 30)
#   VERIFY_RESTORE=1        also restore the new dump into a scratch database on the same
#                           server, count its rows, then drop it: proves the dump restores.
#
# Restoring for real: download a dump from the bucket, then
#   pg_restore --clean --if-exists --no-owner --no-acl --dbname="$TARGET_URL" heos-<stamp>.dump
set -eu

: "${DATABASE_URL:?DATABASE_URL is not set}"
: "${BUCKET:?BUCKET is not set}"
: "${ENDPOINT:?ENDPOINT is not set}"
: "${AWS_ACCESS_KEY_ID:?AWS_ACCESS_KEY_ID is not set}"
: "${AWS_SECRET_ACCESS_KEY:?AWS_SECRET_ACCESS_KEY is not set}"
RETENTION_DAYS="${RETENTION_DAYS:-30}"
PREFIX="postgres"
# Newer AWS CLIs send extra checksum headers by default that some S3-compatible stores reject;
# only send them when an operation actually requires one.
export AWS_REQUEST_CHECKSUM_CALCULATION=when_required
export AWS_RESPONSE_CHECKSUM_VALIDATION=when_required

STAMP="$(date -u +%Y-%m-%dT%H-%M-%SZ)"
NAME="heos-$STAMP.dump"
FILE="/tmp/$NAME"

echo "Dumping database..."
# Custom format: compressed, and restorable table by table with pg_restore.
pg_dump --format=custom --no-owner --no-acl --dbname="$DATABASE_URL" --file="$FILE"
# Fails (and stops the script, before any pruning) if the archive is unreadable.
pg_restore --list "$FILE" >/dev/null
echo "Dump ok: $(du -h "$FILE" | cut -f1)"

if [ "${VERIFY_RESTORE:-0}" = "1" ]; then
  SCRATCH="heos_restore_check"
  # Same server and credentials, different database name. Assumes the URL ends in /<dbname>
  # with no query string, which is how Railway's Postgres URLs look.
  SCRATCH_URL="${DATABASE_URL%/*}/$SCRATCH"
  echo "Verifying restore into scratch database $SCRATCH..."
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE IF EXISTS $SCRATCH" -c "CREATE DATABASE $SCRATCH"
  pg_restore --no-owner --no-acl --exit-on-error --dbname="$SCRATCH_URL" "$FILE"
  psql "$SCRATCH_URL" -v ON_ERROR_STOP=1 -At -c \
    "SELECT 'restored: ' || string_agg(relname || '=' || n_live_tup, ', ' ORDER BY relname) FROM pg_stat_user_tables" || true
  psql "$SCRATCH_URL" -v ON_ERROR_STOP=1 -At -c \
    "SELECT 'row counts: organizations=' || (SELECT count(*) FROM organizations) || ', users=' || (SELECT count(*) FROM users) || ', machines=' || (SELECT count(*) FROM machines)"
  psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q -c "DROP DATABASE $SCRATCH"
  echo "Restore verified and scratch database dropped."
fi

echo "Uploading $NAME..."
aws s3 cp "$FILE" "s3://$BUCKET/$PREFIX/$NAME" --endpoint-url "$ENDPOINT" --only-show-errors
rm -f "$FILE"

# Prune dumps older than RETENTION_DAYS. Names sort by time, so anything sorting before the
# cutoff name is older. Only reached after a successful upload (set -e), so a failing job never
# deletes old backups.
CUTOFF_EPOCH=$(( $(date -u +%s) - RETENTION_DAYS * 86400 ))
CUTOFF_NAME="heos-$(date -u -d "@$CUTOFF_EPOCH" +%Y-%m-%dT%H-%M-%SZ).dump"
aws s3 ls "s3://$BUCKET/$PREFIX/" --endpoint-url "$ENDPOINT" \
  | awk -v cutoff="$CUTOFF_NAME" '$4 ~ /^heos-.*\.dump$/ && $4 < cutoff { print $4 }' \
  | while read -r OLD; do
      echo "Pruning $OLD"
      aws s3 rm "s3://$BUCKET/$PREFIX/$OLD" --endpoint-url "$ENDPOINT" --only-show-errors
    done

echo "Backup complete: s3://$BUCKET/$PREFIX/$NAME"
