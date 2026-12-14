import { createHash } from "node:crypto";

export type SignalRecord = {
  id: string;
  strategyId: string;
  symbol: string;
  timeframe: string;
  side: "buy" | "sell";
  entry: number;
  stop: number;
  target: number;
  /** Calibrated from history, never produced by a language model. */
  confidence: number;
  issuedAt: string;
};

export type LedgerEntry = { seq: number; kind: "signal" | "outcome"; payload: unknown; prevHash: string; hash: string };

const GENESIS = "0".repeat(64);

function digest(seq: number, kind: string, payload: unknown, prevHash: string): string {
  return createHash("sha256").update(JSON.stringify({ seq, kind, payload, prevHash })).digest("hex");
}

/** Signals and their outcomes are only ever appended; any edit or deletion breaks the chain. */
export function append(chain: readonly LedgerEntry[], kind: LedgerEntry["kind"], payload: unknown): LedgerEntry {
  const prevHash = chain.length ? chain[chain.length - 1].hash : GENESIS;
  const seq = chain.length;
  return { seq, kind, payload, prevHash, hash: digest(seq, kind, payload, prevHash) };
}

export function verifyChain(chain: readonly LedgerEntry[]): { ok: true } | { ok: false; brokenAt: number } {
  let prev = GENESIS;
  for (let i = 0; i < chain.length; i++) {
    const e = chain[i];
    if (e.seq !== i || e.prevHash !== prev || e.hash !== digest(e.seq, e.kind, e.payload, e.prevHash)) return { ok: false, brokenAt: i };
    prev = e.hash;
  }
  return { ok: true };
}
