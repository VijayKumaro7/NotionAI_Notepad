"""Sliding-window rate limiter, kept in process memory.

Per process: with several workers each has its own counts, so the effective
limit is multiplied by the worker count. Move the counts to Redis or the
database if you scale out.
"""

import logging
import math
import time
from collections import deque
from threading import Lock

import httpx

from config.settings import Settings

logger = logging.getLogger("chatbot.ratelimit")


class RateLimiter:
    def __init__(self, max_requests: int, window_seconds: float):
        self._max = max_requests
        self._window = window_seconds
        self._hits: dict[str, deque[float]] = {}
        self._lock = Lock()

    @property
    def max_requests(self) -> int:
        return self._max

    @property
    def window_seconds(self) -> float:
        return self._window

    def check(self, key: str) -> float:
        """Record an attempt. Returns 0 if allowed, else seconds until it would be."""
        now = time.monotonic()
        with self._lock:
            hits = self._hits.setdefault(key, deque())
            while hits and now - hits[0] >= self._window:
                hits.popleft()
            if len(hits) >= self._max:
                return self._window - (now - hits[0])
            hits.append(now)
            if len(self._hits) > 10_000:  # bound memory: drop idle keys
                for k in [k for k, v in self._hits.items() if not v or now - v[-1] >= self._window]:
                    del self._hits[k]
            return 0.0


class SharedRateLimiter:
    """The per-user limit, counted by the Node app so every worker shares it.

    With several worker processes the in-memory count above is each worker's
    own, so a limit of ten a minute is ten times the worker count. The Node app
    keeps counts in the database for exactly this reason, and answers here
    (`/api/internal/rate-limit`, bearer `CHAT_SERVICE_SECRET`). When there is no
    secret, or it cannot answer, the local count decides instead: a limiter that
    threw would turn an outage into nobody being able to chat, and one that let
    everything through would turn it into no limit.

    Node's count is a fixed window followed by a lockout of one window, a little
    stricter than the sliding window used locally; `Retry-After` follows
    whichever answered.
    """

    def __init__(
        self,
        local: RateLimiter,
        settings: Settings,
        transport: httpx.AsyncBaseTransport | None = None,
    ):
        self._local = local
        secret = settings.chat_service_secret
        self.enabled = secret is not None and len(secret.get_secret_value()) >= 32
        self._url = settings.auth_api_url.rstrip("/") + "/api/internal/rate-limit"
        self._client = httpx.AsyncClient(
            timeout=settings.auth_timeout,
            transport=transport,
            headers={"Authorization": f"Bearer {secret.get_secret_value()}"} if secret else {},
        )
        self._last_failure_log = 0.0

    async def aclose(self) -> None:
        await self._client.aclose()

    async def check(self, key: str) -> float:
        """0 if allowed, else the seconds to wait."""
        if self.enabled:
            wait = await self._remote(key)
            if wait is not None:
                return wait
        return self._local.check(key)

    async def _remote(self, key: str) -> float | None:
        payload = {
            "key": key,
            "limit": self._local.max_requests,
            "windowSeconds": max(1, round(self._local.window_seconds)),
        }
        try:
            response = await self._client.post(self._url, json=payload)
            if response.status_code != 200:
                raise httpx.HTTPStatusError("status", request=response.request, response=response)
            data = response.json()
            allowed = data["allowed"]
            if not isinstance(allowed, bool):
                raise ValueError("unexpected answer")
            if allowed:
                return 0.0
            return max(1.0, math.ceil(float(data["retryAfterMs"]) / 1000))
        except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
            # Once a minute, not once a request: an outage would flood the log.
            now = time.monotonic()
            if now - self._last_failure_log >= 60:
                self._last_failure_log = now
                logger.error(
                    "shared rate limit unavailable (%s); counting locally", type(exc).__name__
                )
            return None
