export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { notFound, protectedResourceMetadata } from "@/lib/connect/http";

export async function GET() {
  if (!connectEnabled()) return notFound();
  return NextResponse.json(protectedResourceMetadata(), { headers: { "Cache-Control": "public, max-age=300" } });
}
