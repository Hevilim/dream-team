"""Two-factor authentication with TOTP (v2, E1)."""

from fastapi import APIRouter

router = APIRouter(tags=["Auth"])
