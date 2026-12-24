"""Client for the AI provider (NVIDIA NIM, OpenAI-compatible chat completions).

Routes depend on this class only, so swapping providers means changing this
file. The API key is attached here and nowhere else.
"""

import json
import logging
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass

import httpx

from config.settings import Settings

logger = logging.getLogger("chatbot.ai")


def fold_instructions(wire: list[dict], instructions: str) -> list[dict]:
    """Put the instructions at the head of the first user turn instead of in a system message.

    Measured against this provider: with any system message present it reasons
    anyway, whatever `reasoning_effort` says ("none" still spent 64 reasoning
    tokens on a one-sentence answer), and without one "none" spends 0. So a
    request that asked for no thinking carries its instructions in the user turn.
    The person's own text is no less theirs for it, and the note, if there is
    one, is still fenced by a tag nothing in it can name.
    """
    head = f"{instructions}\n\n---\n\n"
    if wire and wire[0]["role"] == "user":
        return [{"role": "user", "content": head + wire[0]["content"]}, *wire[1:]]
    return [{"role": "user", "content": instructions}, *wire]


def usage_summary(usage: object) -> str | None:
    """The token counts as a log fragment, or None. Integers only, by name, so
    nothing the provider puts in that object can reach the log."""
    if not isinstance(usage, dict):
        return None
    details = usage.get("completion_tokens_details")
    fields = {
        "prompt": usage.get("prompt_tokens"),
        "completion": usage.get("completion_tokens"),
        "reasoning": details.get("reasoning_tokens") if isinstance(details, dict) else None,
    }
    parts = [f"{name}={value}" for name, value in fields.items() if type(value) is int]
    return " ".join(parts) or None


class AIServiceError(Exception):
    """Base class. `public_message` is safe to show to a client."""

    status_code = 502
    public_message = "The AI service failed to answer."


class AIServiceTimeout(AIServiceError):
    status_code = 504
    public_message = "The AI service took too long to answer. Please try again."


class AIServiceAuthError(AIServiceError):
    # The server's credentials are wrong; that is not the caller's fault and
    # not something to describe to them.
    status_code = 502
    public_message = "The AI service rejected this server's credentials."


class AIServiceRateLimited(AIServiceError):
    status_code = 429
    public_message = "The AI service is busy. Please try again shortly."


class AIServiceUnavailable(AIServiceError):
    status_code = 502
    public_message = "The AI service is unavailable."


@dataclass(frozen=True)
class ChatMessage:
    role: str
    content: str


@dataclass(frozen=True)
class ChatResult:
    content: str
    model: str
    usage: dict | None


class AIService:
    def __init__(self, settings: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self._settings = settings
        self._client = httpx.AsyncClient(
            timeout=httpx.Timeout(settings.ai_request_timeout, connect=settings.ai_connect_timeout),
            headers={
                "Authorization": f"Bearer {settings.nvidia_api_key.get_secret_value()}",
                "Accept": "application/json",
            },
            transport=transport,
        )

    async def aclose(self) -> None:
        await self._client.aclose()

    def _payload(
        self,
        messages: list[ChatMessage],
        system_prompt: str | None,
        stream: bool,
        effort: str | None = None,
    ) -> dict:
        s = self._settings
        wire = [{"role": m.role, "content": m.content} for m in messages]
        resolved = effort or s.ai_reasoning_effort
        if system_prompt and resolved == "none":
            wire = fold_instructions(wire, system_prompt)
        elif system_prompt:
            wire.insert(0, {"role": "system", "content": system_prompt})
        return {
            "model": s.ai_model,
            "messages": wire,
            "temperature": s.ai_temperature,
            "top_p": s.ai_top_p,
            "max_tokens": s.ai_max_tokens,
            "reasoning_effort": resolved,
            "stream": stream,
            # Streamed replies carry no token counts unless asked: one extra chunk
            # at the end, with no text in it.
            **({"stream_options": {"include_usage": True}} if stream else {}),
        }

    @staticmethod
    def _check_status(status: int) -> None:
        if status in (401, 403):
            raise AIServiceAuthError()
        if status == 429:
            raise AIServiceRateLimited()
        if status >= 400:
            # The provider's body is not logged: it can echo the prompt.
            raise AIServiceError()

    async def chat(
        self,
        messages: list[ChatMessage],
        request_id: str,
        system_prompt: str | None = None,
        effort: str | None = None,
    ) -> ChatResult:
        s = self._settings
        payload = self._payload(messages, system_prompt, stream=False, effort=effort)

        started = time.monotonic()
        try:
            response = await self._client.post(s.nvidia_api_url, json=payload)
        except httpx.TimeoutException as exc:
            logger.warning(
                "[%s] provider timeout after %.1fs", request_id, time.monotonic() - started
            )
            raise AIServiceTimeout() from exc
        except httpx.HTTPError as exc:
            # Log the exception class only: some messages embed the URL or headers.
            logger.error("[%s] provider unreachable: %s", request_id, type(exc).__name__)
            raise AIServiceUnavailable() from exc

        elapsed = time.monotonic() - started
        logger.info(
            "[%s] provider status=%s elapsed=%.2fs", request_id, response.status_code, elapsed
        )
        self._check_status(response.status_code)

        try:
            data = response.json()
            message = data["choices"][0]["message"]
            content = message.get("content") or ""
        except (ValueError, KeyError, IndexError, TypeError) as exc:
            logger.error("[%s] unexpected provider response shape", request_id)
            raise AIServiceError() from exc

        if not content.strip():
            logger.error("[%s] provider returned no content", request_id)
            raise AIServiceError()

        logger.info(
            "[%s] tokens: %s", request_id, usage_summary(data.get("usage")) or "not reported"
        )
        return ChatResult(
            content=content, model=data.get("model", s.ai_model), usage=data.get("usage")
        )

    async def open_stream(
        self,
        messages: list[ChatMessage],
        request_id: str,
        system_prompt: str | None = None,
        effort: str | None = None,
    ) -> "ChatStream":
        """Send the request and return once the provider has answered with headers.

        Errors a caller can still turn into an HTTP status (bad key, rate limit,
        unreachable) are raised here, before any byte is streamed to the browser.
        """
        s = self._settings
        request = self._client.build_request(
            "POST",
            s.nvidia_api_url,
            json=self._payload(messages, system_prompt, stream=True, effort=effort),
            headers={"Accept": "text/event-stream"},
        )
        started = time.monotonic()
        try:
            response = await self._client.send(request, stream=True)
        except httpx.TimeoutException as exc:
            logger.warning(
                "[%s] provider timeout after %.1fs", request_id, time.monotonic() - started
            )
            raise AIServiceTimeout() from exc
        except httpx.HTTPError as exc:
            logger.error("[%s] provider unreachable: %s", request_id, type(exc).__name__)
            raise AIServiceUnavailable() from exc

        logger.info(
            "[%s] provider status=%s headers_after=%.2fs",
            request_id,
            response.status_code,
            time.monotonic() - started,
        )
        try:
            self._check_status(response.status_code)
        except AIServiceError:
            await response.aclose()
            raise
        return ChatStream(response, request_id, s.ai_model, s.ai_stream_max_seconds)


class ChatStream:
    """The provider's server-sent events, as text deltas."""

    def __init__(self, response: httpx.Response, request_id: str, model: str, max_seconds: float):
        self._response = response
        self._request_id = request_id
        self.model = model
        self._max_seconds = max_seconds
        self.usage: dict | None = None

    async def aclose(self) -> None:
        await self._response.aclose()

    async def deltas(self) -> AsyncIterator[str]:
        started = time.monotonic()
        emitted = 0
        completed = False
        try:
            async for line in self._response.aiter_lines():
                if time.monotonic() - started > self._max_seconds:
                    logger.warning(
                        "[%s] stream exceeded %.0fs", self._request_id, self._max_seconds
                    )
                    raise AIServiceTimeout()
                if not line.startswith("data:"):
                    continue
                data = line[5:].strip()
                if data == "[DONE]":
                    break
                try:
                    chunk = json.loads(data)
                except ValueError as exc:
                    logger.error("[%s] malformed stream chunk", self._request_id)
                    raise AIServiceError() from exc
                if isinstance(chunk, dict) and chunk.get("model"):
                    self.model = str(chunk["model"])
                if isinstance(chunk, dict) and isinstance(chunk.get("usage"), dict):
                    self.usage = chunk["usage"]  # the last chunk, with no text
                try:
                    delta = chunk["choices"][0]["delta"].get("content")
                except (KeyError, IndexError, TypeError, AttributeError):
                    continue  # a chunk with no text (role marker, usage, keep-alive)
                if delta:
                    emitted += len(delta)
                    yield delta
            completed = True
        except httpx.TimeoutException as exc:
            logger.warning("[%s] stream stalled", self._request_id)
            raise AIServiceTimeout() from exc
        except httpx.HTTPError as exc:
            logger.error("[%s] stream broke: %s", self._request_id, type(exc).__name__)
            raise AIServiceUnavailable() from exc
        finally:
            if not completed:
                # The caller stopped reading (the browser's Stop, a closed tab) or
                # the stream failed: closing the response below is what ends the
                # provider's generation instead of letting it run on unread.
                logger.info("[%s] stream closed early after %d chars", self._request_id, emitted)
            await self.aclose()

        if emitted == 0:
            logger.error("[%s] provider streamed no content", self._request_id)
            raise AIServiceError()
        logger.info(
            "[%s] stream done chars=%d elapsed=%.2fs tokens: %s",
            self._request_id,
            emitted,
            time.monotonic() - started,
            usage_summary(self.usage) or "not reported",
        )
