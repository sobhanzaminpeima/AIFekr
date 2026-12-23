import { beforeEach, describe, expect, it, vi } from "vitest";

type Row = { symbol: string; interval: string; t: Date; o: number; h: number; l: number; c: number; v: number | null; source: string };
const db = vi.hoisted(() => ({ rows: new Map<number, unknown>(), bulk: 0, single: 0, race: false }));

// In-memory store: the shared test database runs other files at the same time.
vi.mock("@/lib/db/prisma", () => ({
  prisma: {
    tradeCandle: {
      findFirst: async () => {
        const t = Math.max(...db.rows.keys());
        return Number.isFinite(t) ? { t: new Date(t) } : null;
      },
      createMany: async ({ data }: { data: Row[] }) => {
        db.bulk++;
        if (db.race) throw new Error("Unique constraint failed");
        for (const r of data) db.rows.set(r.t.getTime(), r);
        return { count: data.length };
      },
      upsert: async ({ create }: { create: Row }) => {
        db.single++;
        db.rows.set(create.t.getTime(), create);
      },
    },
  },
}));

import { latestStored, saveCandles } from "./store";

const bar = (i: number, c = 1) => ({ t: i * 900_000, o: 1, h: 2, l: 0.5, c });

describe("saving bars", () => {
  beforeEach(() => {
    db.rows.clear();
    Object.assign(db, { bulk: 0, single: 0, race: false });
  });

  it("inserts new bars together and corrects the ones already stored", async () => {
    expect(await latestStored("EURUSD", "15min")).toBeNull();
    expect(await saveCandles("EURUSD", "15min", [bar(1), bar(2)])).toBe(2);
    expect(await saveCandles("EURUSD", "15min", [bar(2, 1.5), ...Array.from({ length: 700 }, (_, i) => bar(i + 3))])).toBe(701);
    expect(db).toMatchObject({ bulk: 2, single: 1 });
    expect(db.rows.size).toBe(702);
    expect(db.rows.get(2 * 900_000)).toMatchObject({ c: 1.5 });
    expect(await latestStored("EURUSD", "15min")).toBe(702 * 900_000);
  });

  it("loses nothing when another writer got there first", async () => {
    db.race = true;
    expect(await saveCandles("EURUSD", "15min", [bar(1), bar(2), bar(3)])).toBe(3);
    expect(db.single).toBe(3);
  });

  it("does nothing for an empty answer", async () => {
    expect(await saveCandles("EURUSD", "15min", [])).toBe(0);
  });
});
