"""House style for everything the model writes: no em or en dashes.

The prompts ask for it (``NO_DASH_RULE``); this module enforces it on the way out, so the rule
holds for text that is returned, stored or streamed even when the model forgets.
"""

from typing import Any

from pydantic import BaseModel

# Em dash, en dash, and their rarer relatives (figure dash, horizontal bar), written as escapes
# so this file itself stays free of the characters.
DASHES = ("\u2014", "\u2013", "\u2012", "\u2015")
_TO_HYPHEN = str.maketrans(dict.fromkeys(DASHES, "-"))

NO_DASH_RULE = (
    "Never use the em dash or the en dash character anywhere in your output. Prefer wording "
    "that does not need a dash (a comma, a colon or two sentences). Where the grammar really "
    "calls for one, as is common in Russian and Kazakh, write a plain hyphen with spaces "
    "around it ( - ) instead, and use a plain hyphen for number ranges and compound words."
)


def strip_dashes(text: str) -> str:
    """Replace every dash character with a plain hyphen. Safe to apply to each streamed delta."""
    return text.translate(_TO_HYPHEN)


def _clean(value: Any) -> Any:
    if isinstance(value, str):
        return strip_dashes(value)
    if isinstance(value, list):
        return [_clean(item) for item in value]
    if isinstance(value, dict):
        return {key: _clean(item) for key, item in value.items()}
    return value


def sanitize_output[T: BaseModel](output: T) -> T:
    """Return a copy of a structured model output with every string cleaned of dashes."""
    return type(output).model_validate(_clean(output.model_dump()))
