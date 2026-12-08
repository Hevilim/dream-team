"""House rule: no em dashes and no en dashes in anything a user can see.

Guards the texts the server itself produces (seed and demo content, templates, push texts,
e-mails, error messages, audit descriptions, the OpenAPI document) and the sanitiser applied to
text written by the AI model, so the characters cannot quietly come back.
"""

import ast
from pathlib import Path

from app.core.text import DASHES, has_dashes, plain_dashes, plain_dashes_deep
from app.demo import content as demo_content
from app.main import app
from app.schemas.ai import AiPlan, AiPlanTask

APP_DIR = Path(__file__).resolve().parent.parent / "app"


def _strings(value):
    if isinstance(value, str):
        yield value
    elif isinstance(value, dict):
        for key, item in value.items():
            yield from _strings(key)
            yield from _strings(item)
    elif isinstance(value, list | tuple | set | frozenset):
        for item in value:
            yield from _strings(item)
    elif hasattr(value, "__dataclass_fields__"):
        for name in value.__dataclass_fields__:
            yield from _strings(getattr(value, name))


def _docstring_nodes(tree: ast.AST) -> set[int]:
    nodes = set()
    for node in ast.walk(tree):
        if isinstance(node, ast.Module | ast.ClassDef | ast.FunctionDef | ast.AsyncFunctionDef):
            body = node.body
            if body and isinstance(body[0], ast.Expr) and isinstance(body[0].value, ast.Constant):
                nodes.add(id(body[0].value))
    return nodes


def test_no_string_literal_in_the_application_contains_a_long_dash():
    """Every string literal in ``app/`` (docstrings and comments aside) is free of them.

    This covers seed, demo and template content, push and e-mail texts, PDF/CSV/iCal labels,
    error messages, audit descriptions, the fixed parts of AI prompts and OpenAPI summaries.
    """
    offenders = []
    for path in sorted(APP_DIR.rglob("*.py")):
        if path.name == "text.py" and path.parent.name == "core":
            continue  # defines the characters it removes
        tree = ast.parse(path.read_text(encoding="utf-8"))
        docstrings = _docstring_nodes(tree)
        for node in ast.walk(tree):
            if (
                isinstance(node, ast.Constant)
                and isinstance(node.value, str)
                and id(node) not in docstrings
                and has_dashes(node.value)
            ):
                offenders.append(f"{path.relative_to(APP_DIR)}:{node.lineno}: {node.value[:60]!r}")
    assert not offenders, "\n".join(offenders)


def test_seed_and_demo_content_is_clean():
    from app import seed

    for source in (
        demo_content.TEXTS,
        demo_content.SAMPLE_TEAMMATES,
        seed.PROJECTS,
        seed.TEAMS,
        seed.SHOWCASE_ACCOUNTS,
        seed.WELCOME_ANNOUNCEMENT,
    ):
        dirty = [text for text in _strings(source) if has_dashes(text)]
        assert not dirty, dirty


def test_openapi_document_is_clean():
    dirty = [text for text in _strings(app.openapi()) if has_dashes(text)]
    assert not dirty, dirty


def test_sanitiser_replaces_both_dashes_everywhere():
    em, en = DASHES
    assert plain_dashes(f"a {em} b {en} c") == "a - b - c"
    assert plain_dashes("no dashes, plain-hyphen") == "no dashes, plain-hyphen"
    plan = AiPlan(
        summary=f"Plan {em} three steps",
        tasks=[
            AiPlanTask(
                title=f"Read 10{en}12 sources",
                description=f"Notes {em} one page",
                priority="low",
                deadline="2026-12-20",
                assignee_id=None,
                estimate_hours=2,
            )
        ],
    )
    cleaned = plain_dashes_deep(plan)
    assert isinstance(cleaned, AiPlan) and isinstance(cleaned.tasks[0], AiPlanTask)
    assert not any(has_dashes(text) for text in _strings(cleaned.model_dump(mode="json")))
    assert cleaned.tasks[0].title == "Read 10-12 sources"
    nested = plain_dashes_deep({"a": [f"x{em}y", (f"z{en}w",)], "n": 3})
    assert nested == {"a": ["x-y", ("z-w",)], "n": 3}
