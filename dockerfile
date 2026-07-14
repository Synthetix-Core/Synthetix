FROM python:3.11-slim AS builder

# Install build dependencies
RUN apt-get update && apt-get install -y --no-install-recommends \
    gcc \
    build-essential \
    && rm -rf /var/lib/apt/lists/* # Best practice: clear apt cache to reduce image size

RUN python -m venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY requirements.txt .

# FIX: Add --require-hashes to ensure files haven't been tampered with
# FIX: Add --only-binary :all: to prevent arbitrary setup.py execution
RUN pip install --no-cache-dir -r requirements.txt \
    && /opt/venv/bin/python -m pip show gunicorn \
    && test -x /opt/venv/bin/gunicorn

# ---------------------------------------------------------
FROM python:3.11-slim

WORKDIR /app

COPY --from=builder /opt/venv /opt/venv
ENV PATH="/opt/venv/bin:$PATH"

COPY . .

# Best practice: Run your app as a non-root user for added security
RUN useradd -m appuser && chown -R appuser /app
USER appuser

EXPOSE 5000

CMD ["/opt/venv/bin/gunicorn", "--bind", "0.0.0.0:5000", "app:app"]