"""Unauthenticated, rate-limited endpoints: share page and iCal feed (v2)."""

from fastapi import APIRouter

router = APIRouter(tags=["Public"])
