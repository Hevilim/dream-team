"""Token prices and cost computation.

Prices are USD per million tokens (Anthropic first-party API). Cache writes use the 5-minute
TTL rate. Models that are not in the table are billed at the most expensive known rate, so an
unknown model can only make the budget guard stricter, never looser.
"""

from dataclasses import dataclass
from decimal import Decimal

MILLION = Decimal(1_000_000)


@dataclass(frozen=True, slots=True)
class ModelPrice:
    input: Decimal
    output: Decimal
    cache_read: Decimal
    cache_write: Decimal


def _price(input_: str, output: str, cache_read: str, cache_write: str) -> ModelPrice:
    return ModelPrice(Decimal(input_), Decimal(output), Decimal(cache_read), Decimal(cache_write))


PRICES: dict[str, ModelPrice] = {
    "claude-haiku-5-5": _price("0.10", "0.50", "0.01", "0.125"),
    "claude-sonnet-5-5": _price("2.00", "10.00", "0.10", "2.50"),
    "claude-sonnet-5": _price("2.00", "10.00", "0.20", "2.50"),  # refusal-fallback target
}
_FALLBACK_PRICE = max(PRICES.values(), key=lambda price: price.output)


@dataclass(frozen=True, slots=True)
class TokenUsage:
    """Token counts of one API call, normalised from the SDK's ``usage`` object."""

    input_tokens: int = 0  # uncached input
    output_tokens: int = 0  # includes thinking tokens
    cache_read_tokens: int = 0
    cache_write_tokens: int = 0

    @classmethod
    def from_sdk(cls, usage) -> "TokenUsage":
        if usage is None:
            return cls()
        return cls(
            input_tokens=getattr(usage, "input_tokens", 0) or 0,
            output_tokens=getattr(usage, "output_tokens", 0) or 0,
            cache_read_tokens=getattr(usage, "cache_read_input_tokens", 0) or 0,
            cache_write_tokens=getattr(usage, "cache_creation_input_tokens", 0) or 0,
        )

    @property
    def total_input_tokens(self) -> int:
        return self.input_tokens + self.cache_read_tokens + self.cache_write_tokens


def cost_usd(model: str, usage: TokenUsage) -> Decimal:
    price = PRICES.get(model, _FALLBACK_PRICE)
    cost = (
        usage.input_tokens * price.input
        + usage.output_tokens * price.output
        + usage.cache_read_tokens * price.cache_read
        + usage.cache_write_tokens * price.cache_write
    ) / MILLION
    return cost.quantize(Decimal("0.000001"))
