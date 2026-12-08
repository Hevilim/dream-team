"""A fake Anthropic SDK shared by the tests: no network, no tokens spent.

Use the ``ai`` fixture (``conftest.py``): it enables AI and routes every SDK call to one
:class:`FakeMessages`, whose attributes (``outputs``, ``text``, ``chunks``, ``error``,
``stop_reason``, ``usage``) script the answers and whose ``calls`` records the requests.

A streamed tool loop is scripted with ``rounds``: each ``stream()`` call consumes the next
entry (built with :func:`fake_round`), e.g.::

    ai.rounds = [
        fake_round("Let me look. ", tools=[tool_call("list_tasks", {"overdue": True})]),
        fake_round(["Two tasks ", "are overdue."]),
    ]

When ``rounds`` is empty (or used up) a stream answers with ``chunks`` as before.
"""

import itertools
from contextlib import asynccontextmanager
from types import SimpleNamespace

_ids = itertools.count(1)


def fake_usage(input_tokens=1000, output_tokens=200, cache_read=0, cache_write=0):
    return SimpleNamespace(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cache_read_input_tokens=cache_read,
        cache_creation_input_tokens=cache_write,
    )


def tool_call(name: str, input: dict | None = None, id: str | None = None) -> SimpleNamespace:
    """A ``tool_use`` content block as the SDK returns it."""
    return SimpleNamespace(
        type="tool_use",
        id=id or f"toolu_{next(_ids):04d}",
        name=name,
        input={} if input is None else input,
    )


def fake_round(
    text: str | list[str] | None = None,
    *,
    tools: list[SimpleNamespace] | None = None,
    stop_reason: str | None = None,
    usage=None,
    error: Exception | None = None,
) -> dict:
    """One scripted streamed response: text deltas, then tool calls.

    ``stop_reason`` defaults to ``tool_use`` when there are tool calls, else to the fake's
    ``stop_reason``. ``error`` is raised mid-stream, after the text deltas were delivered.
    """
    chunks = [text] if isinstance(text, str) else list(text or [])
    return {
        "chunks": chunks,
        "tools": list(tools or []),
        "stop_reason": stop_reason,
        "usage": usage,
        "error": error,
    }


class FakeStream:
    """Stands in for the SDK's ``AsyncMessageStream`` (event iteration and helpers)."""

    def __init__(self, fake: "FakeMessages", kwargs: dict, script: dict | None) -> None:
        self._fake = fake
        self._model = kwargs["model"]
        self._script = script

    async def _events(self):
        fake, script = self._fake, self._script
        if fake.error:
            raise fake.error
        yield SimpleNamespace(type="message_start")
        for chunk in script["chunks"] if script else fake.chunks:
            yield SimpleNamespace(type="text", text=chunk, snapshot="")
        if script and script["error"]:
            raise script["error"]
        for tool in script["tools"] if script else []:
            yield SimpleNamespace(type="content_block_start", content_block=tool)
            yield SimpleNamespace(type="input_json", partial_json="", snapshot=tool.input)
        yield SimpleNamespace(type="message_stop")

    def __aiter__(self):
        return self._events()

    @property
    def text_stream(self):
        async def texts():
            async for event in self._events():
                if event.type == "text":
                    yield event.text

        return texts()

    async def get_final_message(self):
        fake, script = self._fake, self._script
        chunks = script["chunks"] if script else fake.chunks
        tools = script["tools"] if script else []
        # Like the real model, every answer starts with a (signed, empty) thinking block.
        content = [SimpleNamespace(type="thinking", thinking="", signature="fake-signature")]
        if chunks:
            content.append(SimpleNamespace(type="text", text="".join(chunks)))
        content.extend(tools)
        stop_reason = (script or {}).get("stop_reason") or (
            "tool_use" if tools else fake.stop_reason
        )
        return SimpleNamespace(
            content=content,
            usage=(script or {}).get("usage") or fake.usage,
            stop_reason=stop_reason,
            model=self._model,
        )


class FakeMessages:
    """Stands in for ``client.messages`` / ``client.beta.messages``."""

    def __init__(self) -> None:
        self.calls: list[dict] = []
        self.outputs: dict[type, object] = {}
        self.error: Exception | None = None
        self.stop_reason = "end_turn"
        self.chunks = ["Two tasks ", "are overdue."]
        self.text = "Here is the answer."
        self.usage = fake_usage()
        self.rounds: list[dict] = []

    async def parse(self, **kwargs):
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(
            parsed_output=self.outputs.get(kwargs["output_format"]),
            usage=self.usage,
            stop_reason=self.stop_reason,
            model=kwargs["model"],
        )

    async def create(self, **kwargs):
        """Plain-text request: answers with ``self.text``."""
        self.calls.append(kwargs)
        if self.error:
            raise self.error
        return SimpleNamespace(
            content=[SimpleNamespace(type="text", text=self.text)],
            usage=self.usage,
            stop_reason=self.stop_reason,
            model=kwargs["model"],
        )

    def stream(self, **kwargs):
        # The caller keeps appending to its message list during a tool loop, so the request
        # is recorded with a snapshot of the messages as they were sent.
        self.calls.append({**kwargs, "messages": list(kwargs.get("messages", []))})
        script = self.rounds.pop(0) if self.rounds else None
        if callable(script):
            script = script(kwargs)
        fake = self

        @asynccontextmanager
        async def manager():
            yield FakeStream(fake, kwargs, script)

        return manager()
