"""Warning signs of the scams that hit land and home deals, checked in each message as it's sent.

Rules, not a model: each is a pattern for something a scammer asks for (FBI IC3 and FTC warnings
on real-estate and wire fraud): a wire transfer, gift cards or crypto, a deposit to hold a place
sight unseen, new wiring instructions, bank or identity details, moving the talk off the
platform, a seller who's abroad and can't show it. They're fast, run on the machine, and say
exactly what they saw; a match is a warning to the reader, never a block on the message.
"""

import re

RULES: list[tuple[str, re.Pattern, str]] = [
    # Money words only: builders wire shops and string wire fences.
    ("wire", re.compile(r"\bwire\s+transfer|\b(?:wire|wired|wiring)\s+(?:the\s+|a\s+|your\s+)?"
                        r"(?:(?:next|first|second|third|final|last|remaining)\s+)?"
                        r"(?:money|funds|deposit|payment|down payment|amount|balance|\$)"
                        r"|\bsend\s+(?:a\s+|the\s+)?wire\b|\bwiring instructions\b"
                        r"|\b(?:pay|paid|payment|send|sent)\b.{0,40}\b(?:by|via)\s+wire\b"
                        r"|western union|moneygram", re.I),
     "asks for a wire transfer"),
    ("gift_cards", re.compile(r"\bgift ?cards?\b|\b(?:itunes|steam|google play|apple) cards?\b",
                              re.I), "asks for gift cards"),
    ("crypto", re.compile(r"\b(?:bitcoin|btc|crypto(?:currency)?|usdt|tether|ethereum)\b", re.I),
     "asks for cryptocurrency"),
    ("deposit", re.compile(r"\b(?:deposit|holding fee|reservation fee|application fee|earnest)\b"
                           r".{0,80}\b(?:to hold|to reserve|before (?:you|we) (?:see|visit|meet)"
                           r"|today|right away|immediately|asap|via (?:zelle|venmo|cash ?app"
                           r"|paypal))", re.I | re.S),
     "asks for a deposit up front"),
    ("new_instructions", re.compile(r"\b(?:new|updated|changed|different)\s+(?:wire|wiring|bank"
                                    r"|payment|account)\s+(?:instructions|details|info"
                                    r"|information|account)", re.I),
     "sends new payment instructions"),
    ("identity", re.compile(r"\b(?:social security|ssn|bank (?:login|password|pin)"
                            r"|routing (?:and account )?number|online banking|passport"
                            r"|driver'?s licen[cs]e (?:photo|copy|number))\b", re.I),
     "asks for bank or identity details"),
    ("off_platform", re.compile(r"\b(?:whatsapp|telegram|signal app|wechat)\b|\b(?:text|email|"
                                r"contact|message|call) me (?:at|on|via)\b", re.I),
     "wants to move the conversation off Havenland"),
    ("away", re.compile(r"\b(?:out of the country|overseas|abroad|deployed|on a mission"
                        r"|missionary)\b.{0,120}\b(?:can'?t|cannot|unable|not able)\b"
                        r"|\b(?:can'?t|cannot|unable to) (?:show|meet)\b", re.I | re.S),
     "says they can't meet or show the place"),
]  # fmt: skip

ADVICE = (
    "Havenland never asks you to pay through messages. Send money only to a title or escrow "
    "company you've found yourself and confirmed by phone, never on instructions in a message, "
    "and see the land before any deposit. If in doubt, report the message."
)


def flags(text: str) -> list[dict]:
    """The warning signs in a message: [{id, reason}], empty when none."""
    return [{"id": rid, "reason": why} for rid, rx, why in RULES if rx.search(text)]
