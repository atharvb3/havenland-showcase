"""Claude as the app's model, with the weekly spend cap: a stand-in for the Anthropic client (no
network, no spend), and the ledger in a temporary data folder."""

import dataclasses
import json
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import pytest

from app import brief, claude_llm, plan_ai


class FakeMessages:
    def __init__(self, text="A reply.", stop="end_turn", usage=(1000, 500)):
        self.calls = []
        self.text, self.stop, self.usage = text, stop, usage

    async def create(self, **kwargs):
        self.calls.append(kwargs)
        return SimpleNamespace(
            model=kwargs["model"],
            stop_reason=self.stop,
            content=[
                SimpleNamespace(type="thinking", thinking=""),
                SimpleNamespace(type="text", text=self.text),
            ],
            usage=SimpleNamespace(
                input_tokens=self.usage[0],
                output_tokens=self.usage[1],
                cache_read_input_tokens=0,
                cache_creation_input_tokens=0,
            ),
        )


@pytest.fixture
def fake(monkeypatch):
    msgs = FakeMessages()
    monkeypatch.setattr(
        claude_llm, "_api", lambda: SimpleNamespace(beta=SimpleNamespace(messages=msgs))
    )
    monkeypatch.setenv("ANTHROPIC_API_KEY", "test-key-not-real")
    return msgs


@pytest.fixture
def claude(settings):
    return dataclasses.replace(settings, llm="claude", claude_weekly_cap_usd=15.0)


MESSAGES = [{"role": "system", "content": "Be brief."}, {"role": "user", "content": "Hi"}]


async def test_a_reply_is_billed_to_the_ledger(fake, claude):
    text = await claude_llm.chat(claude, MESSAGES, purpose="test", effort="low")
    assert text == "A reply."
    sent = fake.calls[0]
    assert sent["model"] == "claude-opus-5-5" and sent["system"] == "Be brief."
    assert sent["messages"] == [{"role": "user", "content": "Hi"}]
    assert sent["output_config"] == {"effort": "low"} and sent["fallbacks"] == "default"
    assert "temperature" not in sent and "thinking" not in sent
    rows = (claude.data_dir / claude_llm.LEDGER).read_text(encoding="utf-8").splitlines()
    row = json.loads(rows[0])
    # 1,000 in at $4/M and 500 out at $20/M.
    assert row["usd"] == pytest.approx(0.004 + 0.01) and row["purpose"] == "test"
    assert claude_llm.spent_this_week(claude.data_dir) == pytest.approx(0.014)


async def test_the_weekly_cap_refuses_before_calling(fake, claude):
    (claude.data_dir / claude_llm.LEDGER).write_text(
        json.dumps({"at": datetime.now(UTC).isoformat(), "usd": 14.99}) + "\n", encoding="utf-8"
    )
    with pytest.raises(claude_llm.OverBudget, match=r"\$14\.99 spent this week .* of \$15\.00"):
        await claude_llm.chat(claude, MESSAGES, purpose="test")
    assert fake.calls == []  # nothing sent, nothing billed


def test_last_weeks_spend_doesnt_count(tmp_path):
    monday = claude_llm.week_start(datetime(2026, 11, 26, 15, tzinfo=UTC))
    assert monday == datetime(2026, 11, 23, tzinfo=UTC)
    rows = [
        {"at": (monday - timedelta(seconds=1)).isoformat(), "usd": 9.0},
        {"at": monday.isoformat(), "usd": 2.5},
        "not json",
    ]
    (tmp_path / claude_llm.LEDGER).write_text(
        "\n".join(r if isinstance(r, str) else json.dumps(r) for r in rows), encoding="utf-8"
    )
    assert claude_llm.spent_this_week(tmp_path, monday + timedelta(days=3)) == 2.5


def test_an_unknown_model_is_priced_as_the_dearest():
    assert claude_llm.price("claude-something-new") == claude_llm.DEAREST
    u = claude_llm.Usage(input=1_000_000, output=1_000_000, cache_read=1_000_000)
    assert claude_llm.cost("claude-opus-5-5", u) == pytest.approx(4 + 20 + 0.2)


async def test_no_key_and_a_refusal_say_so(fake, claude, monkeypatch):
    fake.stop = "refusal"
    with pytest.raises(claude_llm.ClaudeUnavailable, match="declined"):
        await claude_llm.chat(claude, MESSAGES, purpose="test")
    assert claude_llm.spent_this_week(claude.data_dir) > 0  # a refusal is still billed
    monkeypatch.delenv("ANTHROPIC_API_KEY")
    with pytest.raises(claude_llm.ClaudeUnavailable, match="ANTHROPIC_API_KEY"):
        await claude_llm.chat(claude, MESSAGES, purpose="test")


async def test_the_brief_and_plans_use_claude_when_chosen(fake, claude, client):
    assert await brief.pick_model(client, claude) == "claude-opus-5-5"
    assert await brief._chat(client, claude, "claude-opus-5-5", MESSAGES) == "A reply."
    fake.text = 'Here it is:\n```json\n{"rooms": []}\n```'
    out = await plan_ai._ask(client, claude, "claude-opus-5-5", MESSAGES, {"type": "object"})
    assert out == '{"rooms": []}'
    asked = fake.calls[-1]["messages"][-1]["content"]
    assert asked.startswith("Hi\n\nAnswer with JSON only") and '{"type": "object"}' in asked
    purposes = [
        json.loads(r)["purpose"]
        for r in (claude.data_dir / claude_llm.LEDGER).read_text(encoding="utf-8").splitlines()
    ]
    assert purposes == ["site brief", "floor plan"]


async def test_ollama_stays_the_default(settings, client, monkeypatch):
    assert settings.llm == "ollama"
    monkeypatch.delenv("ANTHROPIC_API_KEY", raising=False)
    claude = dataclasses.replace(settings, llm="claude")
    with pytest.raises(brief.OllamaUnavailable, match="ANTHROPIC_API_KEY"):
        await brief.pick_model(client, claude)
