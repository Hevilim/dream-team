"""Field-level encryption for sensitive columns (FR-34).

Values are encrypted with Fernet (AES in CBC mode with an HMAC-SHA256 authentication tag) using
the key from ``ENCRYPTION_KEY``. :class:`EncryptedText` makes this transparent to the ORM:
Python code sees plaintext, the database only ever stores ciphertext.
"""

from cryptography.fernet import Fernet, InvalidToken
from sqlalchemy import Text
from sqlalchemy.types import TypeDecorator

from app.core.config import settings

_fernet = Fernet(settings.encryption_key.encode())


def encrypt(value: str) -> str:
    return _fernet.encrypt(value.encode("utf-8")).decode("ascii")


def decrypt(token: str) -> str:
    return _fernet.decrypt(token.encode("ascii")).decode("utf-8")


class EncryptedText(TypeDecorator):
    """A text column that is encrypted at rest."""

    impl = Text
    cache_ok = True

    def process_bind_param(self, value: str | None, dialect) -> str | None:
        return None if value is None else encrypt(value)

    def process_result_value(self, value: str | None, dialect) -> str | None:
        if value is None:
            return None
        try:
            return decrypt(value)
        except InvalidToken:
            # Wrong key or corrupted data: never crash a read path, never return ciphertext.
            return ""
