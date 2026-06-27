FROM python:3.12-slim

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc libpq-dev curl \
    && rm -rf /var/lib/apt/lists/*

COPY services/lightrag/pyproject.toml .
RUN pip install --no-cache-dir -e .

COPY services/lightrag/app/ app/
COPY packages/ packages/

EXPOSE 8020

RUN useradd -m -u 1001 appuser && chown -R appuser:appuser /app
USER appuser

CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8020"]
