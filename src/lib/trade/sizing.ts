export type SizingInput = {
  equity: number;
  /** Percent of equity to risk, e.g. 1 for 1%. */
  riskPct: number;
  entry: number;
  stop: number;
  /** Account-currency value of a 1.0 price move for one unit of quantity (1 for stocks/crypto; 100,000 for one standard FX lot quoted in USD). */
  valuePerPoint?: number;
  /** Smallest tradable increment of quantity, e.g. 0.01 lots or 1 share. */
  qtyStep?: number;
};

export type SizingResult = { qty: number; riskAmount: number; riskAtStop: number; riskPerUnit: number; note?: string };

/** Quantity so that a fill at the stop loses no more than the risk budget. Rounds down, never up. */
export function positionSize(input: SizingInput): SizingResult {
  const { equity, riskPct, entry, stop, valuePerPoint = 1, qtyStep = 1 } = input;
  if (!(equity > 0) || !(riskPct > 0) || !(entry > 0) || !(stop > 0)) throw new Error("equity, riskPct, entry and stop must be positive");
  const riskAmount = (equity * riskPct) / 100;
  const riskPerUnit = Math.abs(entry - stop) * valuePerPoint;
  if (riskPerUnit === 0) throw new Error("stop must differ from entry");
  const steps = Math.floor(riskAmount / riskPerUnit / qtyStep + 1e-9);
  const qty = Number((steps * qtyStep).toFixed(10));
  const riskAtStop = qty * riskPerUnit;
  return { qty, riskAmount, riskAtStop, riskPerUnit, ...(qty === 0 ? { note: "stop too wide for this risk budget at the minimum size" } : {}) };
}
