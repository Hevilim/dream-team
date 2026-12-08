"""Optional outgoing e-mail (password reset links). A no-op unless SMTP is configured."""

import logging
from email.message import EmailMessage

import aiosmtplib

from app.core.config import settings

logger = logging.getLogger("dreamteam.mailer")

_RESET_SUBJECT = {
    "en": "DreamTeam — password reset",
    "ru": "DreamTeam — сброс пароля",
    "kk": "DreamTeam — құпиясөзді қалпына келтіру",
}
_RESET_BODY = {
    "en": "Hello!\n\nOpen this link to choose a new password (valid for one hour):\n{url}\n\n"
    "If you did not ask for it, just ignore this e-mail.",
    "ru": "Здравствуйте!\n\n"
    "Перейдите по ссылке, чтобы задать новый пароль (действует один час):\n{url}\n\n"
    "Если вы не запрашивали сброс пароля, просто проигнорируйте это письмо.",
    "kk": "Сәлеметсіз бе!\n\n"
    "Жаңа құпиясөз орнату үшін мына сілтемеге өтіңіз (бір сағат жарамды):\n{url}\n\n"
    "Егер құпиясөзді қалпына келтіруді сұрамаған болсаңыз, бұл хатты елемеңіз.",
}


def reset_url(token: str) -> str:
    return f"{settings.frontend_url.rstrip('/')}/reset-password?token={token}"


async def send_password_reset(email: str, token: str, language: str = "en") -> None:
    """Send the reset link. Failures are logged, never raised (the admin panel is the fallback)."""
    if not settings.smtp_enabled:
        return
    message = EmailMessage()
    message["From"] = settings.smtp_from or settings.smtp_user
    message["To"] = email
    message["Subject"] = _RESET_SUBJECT.get(language, _RESET_SUBJECT["en"])
    message.set_content(_RESET_BODY.get(language, _RESET_BODY["en"]).format(url=reset_url(token)))
    try:
        await aiosmtplib.send(
            message,
            hostname=settings.smtp_host,
            port=settings.smtp_port,
            username=settings.smtp_user or None,
            password=settings.smtp_password or None,
            start_tls=settings.smtp_port != 465,
            use_tls=settings.smtp_port == 465,
            timeout=15,
        )
    except Exception:
        logger.exception("Could not send the password reset e-mail")
