FROM python:3.12-slim AS builder

WORKDIR /build

COPY services/ralph-lrs/pyproject.toml ./services/ralph-lrs/pyproject.toml
COPY packages/ ./packages/

RUN pip install --no-cache-dir --upgrade pip && \
    pip install --no-cache-dir -e ./services/ralph-lrs

FROM python:3.12-slim

WORKDIR /app

COPY --from=builder /usr/local/lib/python3.12/site-packages /usr/local/lib/python3.12/site-packages
COPY --from=builder /usr/local/bin /usr/local/bin

COPY packages/ ./packages/
COPY services/ralph-lrs/pyproject.toml ./services/ralph-lrs/pyproject.toml
COPY services/ralph-lrs/app/ ./services/ralph-lrs/app/

ENV PYTHONPATH=/app
WORKDIR /app/services/ralph-lrs

EXPOSE 8100
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8100"]
