import { NextRequest, NextResponse } from "next/server";
import { UNIVERSE } from "@/lib/trade/data/twelveData";
import { tradeUser } from "@/lib/trade/http/guard";
import { headlinesFor } from "@/lib/trade/news/headlines";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const g = await tradeUser(req);
  if ("error" in g) return g.error;
  const symbol = req.nextUrl.searchParams.get("symbol") || "";
  if (!UNIVERSE.some((u) => u.symbol === symbol)) return NextResponse.json({ error: "unknown symbol" }, { status: 400 });
  return NextResponse.json({ symbol, headlines: await headlinesFor(symbol) });
}
