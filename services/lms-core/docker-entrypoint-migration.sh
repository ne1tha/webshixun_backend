#!/usr/bin/env sh
# Run as an init-container before the main lms-core pod starts.
# Usage: docker run --rm -e DATABASE_URL=... lms-core-image /docker-entrypoint-migration.sh
set -e
cd /app/services/lms-core
echo "[migration] Running alembic upgrade head..."
alembic upgrade head
echo "[migration] Done."
