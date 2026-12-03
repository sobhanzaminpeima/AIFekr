export const dynamic = "force-dynamic";
import { NextResponse } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { authServerMetadata, notFound } from "@/lib/connect/http";

export async function GET() {
  if (!connectEnabled()) return notFound();
  return NextResponse.json(authServerMetadata(), { headers: { "Cache-Control": "public, max-age=300" } });
}
