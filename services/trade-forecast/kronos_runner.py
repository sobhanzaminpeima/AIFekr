"""Runs Kronos and returns independent sample paths (needs torch, pandas, einops, huggingface_hub).

Weights are loaded from a local folder (KRONOS_MODEL_DIR / KRONOS_TOKENIZER_DIR): Hugging Face is not
reachable from the production server, so the weights are copied there once by hand.
"""
from __future__ import annotations

import os
import threading
from typing import Sequence

_predictor = None
# torch.manual_seed is process-global: one inference at a time keeps a seed's result reproducible.
_infer_lock = threading.Lock()


def _load():
    global _predictor
    if _predictor is None:
        import torch
        from kronos_model import Kronos, KronosPredictor, KronosTokenizer

        torch.set_num_threads(int(os.environ.get("KRONOS_THREADS", "4")))
        tok = KronosTokenizer.from_pretrained(os.environ["KRONOS_TOKENIZER_DIR"])
        model = Kronos.from_pretrained(os.environ["KRONOS_MODEL_DIR"])
        _predictor = KronosPredictor(model, tok, device="cpu", max_context=512)
    return _predictor


def sample_paths(candles: Sequence[dict], interval_minutes: int, pred_len: int, samples: int, seed: int) -> list[list[float]]:
    """Each path is an independent draw: the same history is batched `samples` times with sample_count=1,
    so Kronos's internal averaging never mixes them."""
    import pandas as pd
    import torch

    predictor = _load()
    df = pd.DataFrame(
        {
            "open": [c["o"] for c in candles],
            "high": [c["h"] for c in candles],
            "low": [c["l"] for c in candles],
            "close": [c["c"] for c in candles],
            "volume": [c.get("v") or 0.0 for c in candles],
        }
    )
    x_ts = pd.Series(pd.to_datetime([c["t"] for c in candles], unit="ms", utc=True).tz_localize(None))
    last = x_ts.iloc[-1]
    y_ts = pd.Series([last + pd.Timedelta(minutes=interval_minutes * (k + 1)) for k in range(pred_len)])
    with _infer_lock:
        torch.manual_seed(seed)
        out = _predict(predictor, df, x_ts, y_ts, pred_len, samples)
    return [list(map(float, p["close"].tolist())) for p in out]


def _predict(predictor, df, x_ts, y_ts, pred_len, samples):
    return predictor.predict_batch(
        df_list=[df] * samples,
        x_timestamp_list=[x_ts] * samples,
        y_timestamp_list=[y_ts] * samples,
        pred_len=pred_len,
        T=1.0,
        top_p=0.9,
        sample_count=1,
        verbose=False,
    )
