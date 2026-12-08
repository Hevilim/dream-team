"""Helpers for case-insensitive substring search (served by pg_trgm GIN indexes)."""

from sqlalchemy import ColumnElement, or_

MIN_QUERY_LENGTH = 2


def normalize_query(query: str | None) -> str:
    """Trimmed query, or ``""`` when it is too short to search for."""
    query = (query or "").strip()
    return query if len(query) >= MIN_QUERY_LENGTH else ""


def contains(query: str, *columns) -> ColumnElement[bool]:
    """``column ILIKE '%query%'`` over several columns, with LIKE wildcards escaped."""
    escaped = query.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
    pattern = f"%{escaped}%"
    return or_(*(column.ilike(pattern, escape="\\") for column in columns))
