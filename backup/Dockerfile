# Nightly HEOS database backup, run by Railway as a cron service (see railway.json).
# The official Postgres 18 image, so pg_dump matches the server's major version: pg_dump refuses
# to dump a server newer than itself, and the production database runs Postgres 18.
FROM postgres:18-alpine

RUN apk add --no-cache aws-cli

COPY backup.sh /usr/local/bin/backup.sh
RUN chmod +x /usr/local/bin/backup.sh

# Railway starts the container on the cron schedule; the script exits when it's done.
ENTRYPOINT ["/usr/local/bin/backup.sh"]
