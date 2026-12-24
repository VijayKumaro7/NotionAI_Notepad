# The chat service (see README.md). Build from this directory:
#
#   docker build -t notepad-chat .
#   docker run --rm -p 127.0.0.1:8000:8000 --env-file .env notepad-chat
#
# Nothing secret is baked in: .dockerignore keeps .env out of the build context,
# and every setting arrives at run time through the environment.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1

WORKDIR /app

# Dependencies first, so a change to the code does not reinstall them.
COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

# Not root: the service only reads its own files and opens sockets.
RUN useradd --system --no-create-home --uid 10001 chat
USER chat

EXPOSE 8000

# python is already here; curl is not, and is not worth adding to the image.
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
    CMD ["python", "-c", "import urllib.request,sys; sys.exit(0 if urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=4).status == 200 else 1)"]

# --proxy-headers makes the per-address limit see the real client; which
# proxies are believed is FORWARDED_ALLOW_IPS (uvicorn reads it; its default,
# 127.0.0.1, trusts nobody inside a container network). Set it to the address
# of the reverse proxy in front of this container.
CMD ["uvicorn", "main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers"]
