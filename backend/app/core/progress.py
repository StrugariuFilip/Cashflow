from decimal import ROUND_DOWN, Decimal


def progress_percentage(amount: Decimal, target: Decimal) -> float:
    """Rounds down, so 100 means that the full amount was really reached."""
    return float((amount / target * 100).quantize(Decimal("0.1"), rounding=ROUND_DOWN))
