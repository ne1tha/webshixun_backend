FROM python:3.12-slim AS builder
WORKDIR /build
COPY services/discussion/pyproject.toml ./services/discussion/pyproject.toml
COPY packages/ ./packages/
RUN pip install --no-cache-dir --upgrade pip && pip install --no-cache-dir -e ./services/discussion

FROM python:3.12-slim
WORKDIR /app
COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin
COPY packages/ ./packages/
COPY services/discussion/pyproject.toml ./services/discussion/pyproject.toml
COPY services/discussion/discussion_service/ ./services/discussion/discussion_service/
COPY services/discussion/app.py ./services/discussion/app.py
COPY services/discussion/alembic/ ./services/discussion/alembic/
COPY services/discussion/alembic.ini ./services/discussion/alembic.ini
ENV PYTHONPATH=/app
WORKDIR /app/services/discussion
RUN useradd -r -u 1001 -m appuser && chown -R appuser /app
USER appuser
EXPOSE 8000
ENTRYPOINT ["sh", "-c", "uvicorn app:create_app --factory --host 0.0.0.0 --port 8000 --workers ${UVICORN_WORKERS:-1}"]
