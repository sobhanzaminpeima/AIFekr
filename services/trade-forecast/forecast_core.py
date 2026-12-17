"""Turns many sampled future paths into an honest probabilistic forecast.

Kronos's own `predict` averages its samples, which hides the spread. Here every path is kept and the
forecast is reported as quantiles, the probability of finishing higher, and the expected range.
This module has no heavy dependencies so it can be tested anywhere.
"""
from __future__ import annotations

import math
from typing import Sequence

QUANTILES = (0.1, 0.5, 0.9)


def quantile(sorted_values: Sequence[float], q: float) -> float:
    """Linear-interpolated quantile of already sorted values."""
    if not sorted_values:
        raise ValueError("no values")
    pos = (len(sorted_values) - 1) * q
    lo, hi = math.floor(pos), math.ceil(pos)
    return sorted_values[lo] + (sorted_values[hi] - sorted_values[lo]) * (pos - lo)


def summarize_paths(last_close: float, paths: Sequence[Sequence[float]]) -> dict:
    """`paths` are sampled closes for each future step. Returns per-step bands and end-of-horizon odds."""
    if len(paths) < 2:
        raise ValueError("need at least 2 sampled paths for a probabilistic forecast")
    steps = len(paths[0])
    if steps == 0 or any(len(p) != steps for p in paths):
        raise ValueError("paths must be non-empty and the same length")
    if any(not math.isfinite(x) or x <= 0 for p in paths for x in p):
        raise ValueError("paths contain non-positive or non-finite prices")
    bands = []
    for k in range(steps):
        col = sorted(p[k] for p in paths)
        bands.append({"step": k + 1, **{f"q{int(q * 100)}": quantile(col, q) for q in QUANTILES}})
    finals = sorted(p[-1] for p in paths)
    highs = sorted(max(p) for p in paths)
    lows = sorted(min(p) for p in paths)
    return {
        "samples": len(paths),
        "lastClose": last_close,
        "bands": bands,
        "pUp": sum(1 for x in finals if x > last_close) / len(finals),
        "expectedRangePct": (quantile(highs, 0.5) - quantile(lows, 0.5)) / last_close * 100,
        "q10EndPct": (quantile(finals, 0.1) / last_close - 1) * 100,
        "q90EndPct": (quantile(finals, 0.9) / last_close - 1) * 100,
    }
