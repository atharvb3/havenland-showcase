"""Claude (Anthropic API) as the app's language model, in place of local Ollama, with a weekly
spend cap kept in code.

Off by default: the free local Ollama stays the app's model. HAVENLAND_LLM=claude in .env turns
this on, with ANTHROPIC_API_KEY set there too (never in git). Atharv approved Claude for
development and testing on 2026-11-24 with a $15 a week cap (CLAUDE_WEEKLY_CAP_USD).

The ledger, data/claude_spend.jsonl, has a line per billed call: when, the model, what it was
for, the tokens and the dollars. A call is refused when this week's spend (Monday 00:00 UTC on),
plus calls in flight, plus this call's worst case (its input, estimated, and all of max_tokens
as output) would pass the cap. Prices are Anthropic's list prices per million tokens, read from
the claude-api reference on 2026-11-24; a model not listed is priced as the dearest listed, so
the cap errs on the safe side.
"""

import asyncio
import json
import os
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path

import anthropic

from app.config import Settings

LEDGER = "claude_spend.jsonl"
FALLBACK_BETA = "server-side-fallback-2026-07-01"
# $ per million tokens: input, output, cache read, cache write (5-minute, 1.25 × input).
PRICES = {
    "claude-opus-5-5": (4.0, 20.0, 0.20, 5.0),
    "claude-sonnet-5-5": (2.0, 10.0, 0.10, 2.5),
    "claude-haiku-5-5": (0.10, 0.50, 0.01, 0.125),
    "claude-opus-5": (5.0, 25.0, 0.50, 6.25),
    "claude-opus-4-8": (5.0, 25.0, 0.50, 6.25),
    "claude-sonnet-5": (2.0, 10.0, 0.20, 2.5),
}
DEAREST = (10.0, 50.0, 1.0, 12.5)
CHARS_PER_TOKEN = 3  # a cautious estimate for the worst-case check (English runs nearer 4)


class ClaudeUnavailable(Exception):
    """No key, over the cap, a refusal, or the API failed: said in words for the page."""


class OverBudget(ClaudeUnavailable):
    pass


@dataclass(frozen=True)
class Usage:
    input: int
    output: int
    cache_read: int = 0
    cache_write: int = 0


def price(model: str) -> tuple[float, float, float, float]:
    return PRICES.get(model, DEAREST)


def cost(model: str, u: Usage) -> float:
    p_in, p_out, p_read, p_write = price(model)
    return (
        u.input * p_in + u.output * p_out + u.cache_read * p_read + u.cache_write * p_write
    ) / 1e6


def week_start(now: datetime) -> datetime:
    day = now.astimezone(UTC).replace(hour=0, minute=0, second=0, microsecond=0)
    return day - timedelta(days=day.weekday())


def _ledger(data_dir: Path) -> Path:
    return data_dir / LEDGER


def spent_this_week(data_dir: Path, now: datetime | None = None) -> float:
    start = week_start(now or datetime.now(UTC))
    path = _ledger(data_dir)
    if not path.exists():
        return 0.0
    total = 0.0
    for line in path.read_text(encoding="utf-8").splitlines():
        try:
            row = json.loads(line)
            if datetime.fromisoformat(row["at"]) >= start:
                total += float(row["usd"])
        except (ValueError, KeyError, TypeError):
            continue
    return total


def record(data_dir: Path, model: str, purpose: str, u: Usage) -> float:
    usd = cost(model, u)
    row = {
        "at": datetime.now(UTC).isoformat(timespec="seconds"),
        "model": model,
        "purpose": purpose,
        "input": u.input,
        "output": u.output,
        "cache_read": u.cache_read,
        "cache_write": u.cache_write,
        "usd": round(usd, 6),
    }
    data_dir.mkdir(parents=True, exist_ok=True)
    with _ledger(data_dir).open("a", encoding="utf-8") as f:
        f.write(json.dumps(row) + "\n")
    return usd


_lock = asyncio.Lock()
_pending = 0.0  # worst cases of calls in flight
_client: anthropic.AsyncAnthropic | None = None


def has_key() -> bool:
    return bool(os.getenv("ANTHROPIC_API_KEY", "").strip())


def _api() -> anthropic.AsyncAnthropic:
    global _client
    if _client is None:
        _client = anthropic.AsyncAnthropic()  # reads ANTHROPIC_API_KEY (loaded from .env)
    return _client


def worst_case(model: str, system: str, messages: list[dict], max_tokens: int) -> float:
    chars = len(system) + sum(len(json.dumps(m["content"])) for m in messages)
    p_in, p_out, _, _ = price(model)
    return (chars / CHARS_PER_TOKEN * p_in + max_tokens * p_out) / 1e6


def split_system(messages: list[dict]) -> tuple[str, list[dict]]:
    """Ollama-style messages (a leading system message) as Claude's system and messages."""
    system = "\n\n".join(m["content"] for m in messages if m["role"] == "system")
    rest = [
        {"role": m["role"], "content": m["content"]}
        for m in messages
        if m["role"] in ("user", "assistant")
    ]
    return system, rest


async def chat(
    settings: Settings,
    messages: list[dict],
    *,
    purpose: str,
    max_tokens: int = 8000,
    effort: str = "low",
    schema: dict | None = None,
) -> str:
    """One Claude reply's text. `schema` asks for JSON matching it (structured outputs)."""
    global _pending
    if not has_key():
        raise ClaudeUnavailable("ANTHROPIC_API_KEY isn't set in .env.")
    model = settings.claude_model
    system, rest = split_system(messages)
    worst = worst_case(model, system, rest, max_tokens)
    async with _lock:
        spent = spent_this_week(settings.data_dir)
        if spent + _pending + worst > settings.claude_weekly_cap_usd:
            raise OverBudget(
                f"Claude's weekly cap is reached: ${spent:.2f} spent this week (since Monday, "
                f"UTC) of ${settings.claude_weekly_cap_usd:.2f}. Ask Atharv to raise "
                "CLAUDE_WEEKLY_CAP_USD, or switch back to Ollama (HAVENLAND_LLM=ollama)."
            )
        _pending += worst
    try:
        output_config: dict = {"effort": effort}
        if schema is not None:
            output_config["format"] = {"type": "json_schema", "schema": schema}
        kwargs = {
            "model": model,
            "max_tokens": max_tokens,
            "messages": rest,
            "output_config": output_config,
            # Opus 5.5 / Sonnet 5.5: a declined request is re-run on a fallback model the API
            # picks by the refusal's category, in the same call.
            "betas": [FALLBACK_BETA],
            "fallbacks": "default",
        }
        if system:
            kwargs["system"] = system
        try:
            res = await _api().beta.messages.create(**kwargs)
        except anthropic.AuthenticationError as err:
            raise ClaudeUnavailable(
                "Claude refused the API key (check ANTHROPIC_API_KEY)."
            ) from err
        except anthropic.RateLimitError as err:
            raise ClaudeUnavailable("Claude's rate limit is reached; try again shortly.") from err
        except anthropic.BadRequestError as err:
            raise ClaudeUnavailable(f"Claude couldn't take the request: {err.message}") from err
        except anthropic.APIStatusError as err:
            raise ClaudeUnavailable(f"Claude answered HTTP {err.status_code}.") from err
        except anthropic.APIConnectionError as err:
            raise ClaudeUnavailable("Claude couldn't be reached (network).") from err
        u = res.usage
        record(
            settings.data_dir,
            res.model or model,
            purpose,
            Usage(
                input=u.input_tokens or 0,
                output=u.output_tokens or 0,
                cache_read=getattr(u, "cache_read_input_tokens", 0) or 0,
                cache_write=getattr(u, "cache_creation_input_tokens", 0) or 0,
            ),
        )
        if res.stop_reason == "refusal":
            raise ClaudeUnavailable("Claude declined to answer this one.")
        if res.stop_reason == "max_tokens":
            raise ClaudeUnavailable("Claude's answer ran past its length limit.")
        return "".join(b.text for b in res.content if b.type == "text").strip()
    finally:
        async with _lock:
            _pending -= worst
