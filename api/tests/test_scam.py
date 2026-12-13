"""The scam warning signs: what they catch in land-deal messages, and what they leave alone."""

import pytest

from app.scam import flags


@pytest.mark.parametrize(
    "text, expect",
    [
        ("Wire the $5,000 deposit to my account today.", {"wire", "deposit"}),
        ("Please wire the next payment to our new account", {"wire"}),
        ("Pay this change by wire to our new account", {"wire"}),
        ("The fence posts are tied by wire", set()),
        ("Pay with Apple gift cards", {"gift_cards"}),
        ("I only take bitcoin", {"crypto"}),
        ("Send a deposit to hold it before you see it, via Zelle", {"deposit"}),
        ("Our title company sent updated wiring instructions", {"wire", "new_instructions"}),
        ("Send me your social security number and bank login", {"identity"}),
        ("Text me at 555-0100 or on WhatsApp", {"off_platform"}),
        ("I'm deployed overseas so I can't show the land", {"away"}),
    ],
)
def test_warning_signs(text, expect):
    assert {f["id"] for f in flags(text)} == expect


@pytest.mark.parametrize(
    "text",
    [
        "We'll wire the shop for 240V and run the wiring to the barn.",
        "The barbed wire fence on the north line needs work.",
        "Is the well permitted? Can we meet Saturday at the gate?",
        "Earnest money goes to the title company at closing.",
    ],
)
def test_ordinary_messages_pass(text):
    assert flags(text) == []
