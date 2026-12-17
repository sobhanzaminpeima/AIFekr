"""AIFekr Trade forecast service. Internal only: bind to 127.0.0.1 and require FORECAST_TOKEN.

    uvicorn app:app --host 127.0.0.1 --port 8601
"""
from __future__ import annotations

import hmac
import os

from fastapi import FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

from forecast_core import summarize_paths

app = FastAPI(title="aifekr-trade-forecast", docs_url=None, redoc_url=None)
MODEL_NAME = os.environ.get("KRONOS_MODEL_NAME", "Kronos-small")


class Bar(BaseModel):
    t: int
    o: float = Field(gt=0)
    h: float = Field(gt=0)
    l: float = Field(gt=0)
    c: float = Field(gt=0)
    v: float | None = None


class ForecastRequest(BaseModel):
    candles: list[Bar] = Field(min_length=64, max_length=512)
    intervalMinutes: int = Field(gt=0, le=1440)
    predLen: int = Field(default=24, ge=1, le=120)
    samples: int = Field(default=32, ge=8, le=128)
    seed: int = 19


def _auth(authorization: str | None) -> None:
    token = os.environ.get("FORECAST_TOKEN", "")
    given = (authorization or "").removeprefix("Bearer ")
    if not token or not hmac.compare_digest(given, token):
        raise HTTPException(status_code=401, detail="unauthorized")


@app.get("/health")
def health() -> dict:
    return {"ok": True, "model": MODEL_NAME}


@app.post("/forecast")
def forecast(req: ForecastRequest, authorization: str | None = Header(default=None)) -> dict:
    _auth(authorization)
    from kronos_runner import sample_paths

    candles = [b.model_dump() for b in req.candles]
    if any(candles[i]["t"] <= candles[i - 1]["t"] for i in range(1, len(candles))):
        raise HTTPException(status_code=422, detail="candles must be strictly ascending")
    paths = sample_paths(candles, req.intervalMinutes, req.predLen, req.samples, req.seed)
    return {"model": MODEL_NAME, "seed": req.seed, **summarize_paths(candles[-1]["c"], paths)}
