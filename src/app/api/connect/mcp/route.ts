export const dynamic = "force-dynamic";
// AIFekr Connect MCP endpoint (Streamable HTTP, stateless JSON). Every request needs a Connect access token
// bound to this resource; unauthenticated requests get 401 + WWW-Authenticate pointing at the resource metadata.
import { NextRequest, NextResponse } from "next/server";
import { connectEnabled } from "@/lib/connect/config";
import { NO_STORE, notFound, unauthorized } from "@/lib/connect/http";
import { handleRpc } from "@/lib/connect/mcp";
import { verifyAccessToken } from "@/lib/connect/oauth";

const MAX_BODY = 256 * 1024;

export async function POST(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  const bearer = req.headers.get("authorization")?.match(/^Bearer ([A-Za-z0-9._~+/=-]+)$/)?.[1];
  if (!bearer) return unauthorized("invalid_request", "Missing access token");
  const identity = await verifyAccessToken(bearer);
  if (!identity) return unauthorized("invalid_token", "Access token is invalid, expired or revoked");
  const text = await req.text();
  if (text.length > MAX_BODY) return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32600, message: "Request too large" } }, { status: 413 });
  let body: unknown;
  try { body = JSON.parse(text); } catch { return NextResponse.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 }); }
  const msgs = Array.isArray(body) ? body.slice(0, 20) : [body];
  const out = (await Promise.all(msgs.map((m) => handleRpc(m as never, identity)))).filter(Boolean);
  if (!out.length) return new NextResponse(null, { status: 202 });
  return NextResponse.json(Array.isArray(body) ? out : out[0], { headers: NO_STORE });
}

export async function GET() {
  if (!connectEnabled()) return notFound();
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}

export async function DELETE() {
  if (!connectEnabled()) return notFound();
  return new NextResponse(null, { status: 405, headers: { Allow: "POST" } });
}
