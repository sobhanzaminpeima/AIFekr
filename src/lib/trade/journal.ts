import { z } from "zod";

const num = z.number().finite();
export const PositionSchema = z.object({
  id: z.string().min(1).max(64),
  symbol: z.string().min(1).max(12),
  side: z.enum(["buy", "sell"]),
  qty: num.nonnegative(),
  entry: num, stop: num, target: num,
  openedAt: num, closedAt: num.optional(), exit: num.optional(), r: num.optional(),
  note: z.string().max(500).optional(), mood: z.string().max(20).optional(),
});
export const SettingsSchema = z.object({
  equity: num.positive().max(1e9), riskPct: num.positive().max(10), dailyLossLimitPct: num.positive().max(50),
  maxTradesPerDay: z.number().int().min(1).max(100), minRewardRisk: num.min(0).max(20),
});
export const JournalSchema = z.object({ positions: z.array(PositionSchema).max(1000), settings: SettingsSchema.optional() });
export type Journal = z.infer<typeof JournalSchema>;

/** Keeps every open position and the newest closed ones, so one user's row stays small. */
export function trimJournal(j: Journal, keepClosed = 500): Journal {
  const open = j.positions.filter((p) => p.closedAt === undefined);
  const closed = j.positions.filter((p) => p.closedAt !== undefined).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0)).slice(0, keepClosed);
  return { ...j, positions: [...open, ...closed].sort((a, b) => a.openedAt - b.openedAt) };
}
