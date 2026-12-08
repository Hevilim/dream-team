"""A fake Anthropic SDK shared by the tests: no network, no tokens spent.

Use the ``ai`` fixture (``conftest.py``): it enables AI and routes every SDK call to one
:class:`FakeMessages`, whose attributes (``outputs``, ``text``, ``chunks``, ``error``,
``stop_reason``, ``usage``) script the answers and whose ``calls`` records the requests.
"""

from contextlib import asynccontextmanager
from types import SimpleNamespace


def fake_usage(input_tokens=1000, output_tokens=200, cache_read=0, cache_write=0):
    return SimpleNamespace(
        input_tokens=input_tokens,
        output_tokens=output_tokens,
        cache_read_input_tokens=cache_read,
        cache_creation_input_tokens=cache_write,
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
        self.calls.append(kwargs)
        fake = self

        async def text_stream():
            if fake.error:
                raise fake.error
            for chunk in fake.chunks:
                yield chunk

        async def get_final_message():
            return SimpleNamespace(
                usage=fake.usage, stop_reason=fake.stop_reason, model=kwargs["model"]
            )

        @asynccontextmanager
        async def manager():
            yield SimpleNamespace(text_stream=text_stream(), get_final_message=get_final_message)

        return manager()
