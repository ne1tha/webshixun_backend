FROM python:3.12-slim AS builder
WORKDIR /build
COPY services/community/pyproject.toml ./services/community/pyproject.toml
COPY packages/ ./packages/
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -e ./services/community

FROM python:3.12-slim
WORKDIR /app
COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin
COPY packages/ ./packages/
COPY services/community/pyproject.toml ./services/community/pyproject.toml
COPY services/community/community_service/ ./services/community/community_service/
COPY services/community/app.py ./services/community/app.py
COPY services/community/alembic/ ./services/community/alembic/
COPY services/community/alembic.ini ./services/community/alembic.ini
ENV PYTHONPATH=/app
WORKDIR /app/services/community
RUN useradd -r -u 1001 -m appuser && chown -R appuser /app
USER appuser
EXPOSE 8000
ENTRYPOINT ["sh", "-c", "uvicorn app:create_app --factory --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS:-1}"]
