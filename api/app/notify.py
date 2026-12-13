"""Email alerts: a new message or request, a new bid on my project, my bid answered.

Off unless the server has a mail server set in .env (SMTP_HOST and the rest below; any SMTP
service: a mail provider's free tier, the host's relay, a Gmail app password for testing), and
only to people who turned on "Email me about messages and bids" in Settings. The email says who
and what, with a link: never the message's words (email isn't private), never anyone's email
address. One email per conversation or project per QUIET_S, so a busy thread isn't a flood.

    SMTP_HOST=smtp.example.com
    SMTP_PORT=587                  # 587 STARTTLS (default) or 465 SSL
    SMTP_USER=...
    SMTP_PASSWORD=...
    SMTP_FROM=Havenland <alerts@example.com>
    HAVENLAND_PUBLIC_URL=https://havenland.example   # for the links (default localhost:8080)
"""

import logging
import os
import smtplib
import ssl
import time
from dataclasses import dataclass
from email.message import EmailMessage

log = logging.getLogger("havenland.notify")
QUIET_S = 15 * 60


@dataclass(frozen=True)
class Mailer:
    host: str
    port: int
    user: str
    password: str
    sender: str
    base_url: str


def from_env() -> Mailer | None:
    host = os.getenv("SMTP_HOST", "").strip()
    sender = os.getenv("SMTP_FROM", "").strip()
    if not host or not sender:
        return None
    return Mailer(
        host=host,
        port=int(os.getenv("SMTP_PORT", "587") or 587),
        user=os.getenv("SMTP_USER", "").strip(),
        password=os.getenv("SMTP_PASSWORD", ""),
        sender=sender,
        base_url=os.getenv("HAVENLAND_PUBLIC_URL", "http://localhost:8080").rstrip("/"),
    )


def compose(m: Mailer, to: str, subject: str, line: str, path: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = m.sender
    msg["To"] = to
    msg["Subject"] = subject
    link = f"{m.base_url}{path}"
    msg.set_content(
        f"{line}\n\nOpen it on Havenland: {link}\n\n"
        "You get these because you turned on email alerts in Havenland's Settings; turn them "
        f"off there: {m.base_url}/settings\n"
    )
    return msg


def send(m: Mailer, msg: EmailMessage) -> bool:
    """Send one email; a failure is logged, never raised (an alert isn't worth an error)."""
    try:
        ctx = ssl.create_default_context()
        if m.port == 465:
            with smtplib.SMTP_SSL(m.host, m.port, context=ctx, timeout=20) as s:
                if m.user:
                    s.login(m.user, m.password)
                s.send_message(msg)
        else:
            with smtplib.SMTP(m.host, m.port, timeout=20) as s:
                s.starttls(context=ctx)
                if m.user:
                    s.login(m.user, m.password)
                s.send_message(msg)
        return True
    except (OSError, smtplib.SMTPException) as err:
        log.warning("alert email to %s failed: %s", msg["To"], err)
        return False


def compose_reset(m: Mailer, to: str, token: str) -> EmailMessage:
    msg = EmailMessage()
    msg["From"] = m.sender
    msg["To"] = to
    msg["Subject"] = "Reset your Havenland password"
    msg.set_content(
        "Someone (we hope you) asked to reset the password for this Havenland account.\n\n"
        f"Set a new one here: {m.base_url}/reset?token={token}\n\n"
        "The link works once, for an hour. If you didn't ask, ignore this email: your password "
        "hasn't changed.\n"
    )
    return msg


class Notifier:
    def __init__(self, accounts, mailer: Mailer | None = None, sender=send):
        self.acc = accounts
        self.mailer = mailer
        self._send = sender
        self._last: dict[tuple[str, str], float] = {}

    @property
    def enabled(self) -> bool:
        return self.mailer is not None

    def reset_link(self, to: str, token: str) -> bool:
        """A password reset link: asked for by the person, so sent whatever their alert setting."""
        if self.mailer is None:
            return False
        return self._send(self.mailer, compose_reset(self.mailer, to, token))

    def alert(self, user_id: str, key: str, subject: str, line: str, path: str) -> bool:
        """Email one person about one thing (key: a conversation or project), if they want it
        and they haven't had one about the same thing in the last QUIET_S."""
        if self.mailer is None:
            return False
        user = self.acc.get(user_id)
        if user is None or not user.settings.email_updates:
            return False
        now = time.time()
        if now - self._last.get((user_id, key), 0) < QUIET_S:
            return False
        self._last[(user_id, key)] = now
        return self._send(self.mailer, compose(self.mailer, user.email, subject, line, path))
