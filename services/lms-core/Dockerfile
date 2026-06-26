FROM python:3.12-slim AS builder

WORKDIR /build

# Install dependencies from pyproject.toml first (layer-cached until pyproject.toml changes)
COPY services/lms-core/pyproject.toml ./services/lms-core/pyproject.toml
COPY packages/ ./packages/

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -e ./services/lms-core

# ── runtime image ──────────────────────────────────────────────────────────────
FROM python:3.12-slim

WORKDIR /app

COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

COPY packages/ ./packages/
COPY services/lms-core/pyproject.toml ./services/lms-core/pyproject.toml
COPY services/lms-core/lms_core/ ./services/lms-core/lms_core/
COPY services/lms-core/app.py ./services/lms-core/app.py
COPY services/lms-core/alembic/ ./services/lms-core/alembic/
COPY services/lms-core/alembic.ini ./services/lms-core/alembic.ini
COPY services/lms-core/docker-entrypoint-migration.sh ./docker-entrypoint-migration.sh

RUN chmod +x ./docker-entrypoint-migration.sh

ENV PYTHONPATH=/app
# INTERNAL_API_KEY must be set in production; the app will reject internal requests
# if this is missing. Set this via your secrets manager / k8s secret.
ENV INTERNAL_API_KEY=""
WORKDIR /app/services/lms-core

RUN useradd -r -u 1001 -m appuser && chown -R appuser /app
USER appuser

EXPOSE 8000
# Use UVICORN_WORKERS env var to control worker count (default 1 for dev, set ≥2 for prod).
ENTRYPOINT ["sh", "-c", "uvicorn app:create_app --factory --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS:-1}"]
