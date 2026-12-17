// Minimal MCP (Streamable HTTP, stateless, JSON responses) for AIFekr Connect: initialize, ping, tools/list,
// tools/call. Kept dependency-free and small so every path is auditable; see docs/connect/DECISIONS.md.
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import { rateLimit } from "@/lib/utils/rateLimit";
import type { ConnectIdentity } from "./oauth";
import { ToolError, callTool, listTools } from "./tools";

export const SUPPORTED_PROTOCOLS = ["2025-06-18", "2025-03-26", "2025-11-25"];
const INSTRUCTIONS = "AIFekr tools read the user's own AIFekr CRM and property portfolio. Use get_account_access first. Never invent numbers: report tool data with its as_of time. Writing tasks needs preview_crm_followup_tasks, then explicit user approval, then create_crm_followup_tasks. These tools never send messages, publish, or charge credits.";

type Rpc = { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> };
const ok = (id: Rpc["id"], result: unknown) => ({ jsonrpc: "2.0", id: id ?? null, result });
const fail = (id: Rpc["id"], code: number, message: string) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });

async function audit(identity: ConnectIdentity, tool: string, decision: string, result: string, requestId: string, started: number) {
  await prisma.connectAudit.create({ data: { grantId: identity.grantId, userId: identity.userId, tool: tool.slice(0, 80), decision, result: result.slice(0, 40), requestId, durationMs: Date.now() - started } }).catch(() => undefined);
}

export async function handleRpc(msg: Rpc, identity: ConnectIdentity): Promise<object | null> {
  if (msg?.jsonrpc !== "2.0" || typeof msg.method !== "string") return fail(msg?.id, -32600, "Invalid request");
  const isNotification = msg.id === undefined;
  switch (msg.method) {
    case "initialize": {
      const asked = typeof msg.params?.protocolVersion === "string" ? msg.params.protocolVersion : "";
      return ok(msg.id, { protocolVersion: SUPPORTED_PROTOCOLS.includes(asked) ? asked : SUPPORTED_PROTOCOLS[0], capabilities: { tools: { listChanged: false } }, serverInfo: { name: "aifekr", title: "AIFekr", version: "1.0.0" }, instructions: INSTRUCTIONS });
    }
    case "notifications/initialized":
    case "notifications/cancelled":
      return null;
    case "ping":
      return ok(msg.id, {});
    case "tools/list":
      return ok(msg.id, { tools: listTools() });
    case "tools/call": {
      const name = typeof msg.params?.name === "string" ? msg.params.name : "";
      const requestId = randomUUID();
      const started = Date.now();
      const rl = rateLimit(`connect:${identity.grantId}`, 60, 60_000);
      if (!rl.allowed) { await audit(identity, name, "denied", "rate_limited", requestId, started); return ok(msg.id, errorResult("rate_limited", `Too many requests. Retry in ${rl.retryAfterSec}s.`, true, requestId)); }
      try {
        const data = await callTool(identity, name, msg.params?.arguments);
        await audit(identity, name, "allowed", "ok", requestId, started);
        const structured = { status: "ok", request_id: requestId, ...data };
        return ok(msg.id, { structuredContent: structured, content: [{ type: "text", text: JSON.stringify(structured) }] });
      } catch (e) {
        const te = e instanceof ToolError ? e : new ToolError("temporarily_unavailable", "Something went wrong in AIFekr. Try again shortly.", true);
        if (!(e instanceof ToolError)) console.error("[connect] tool failure", name, requestId, (e as Error)?.message);
        await audit(identity, name, te.code.endsWith("denied") || te.code === "tenant_forbidden" || te.code === "disabled" ? "denied" : "allowed", te.code, requestId, started);
        return ok(msg.id, errorResult(te.code, te.message, te.retryable, requestId));
      }
    }
    default:
      return isNotification ? null : fail(msg.id, -32601, "Method not found");
  }
}

function errorResult(code: string, message: string, retryable: boolean, requestId: string) {
  const structured = { status: "error", request_id: requestId, error: { code, message, retryable } };
  return { isError: true, structuredContent: structured, content: [{ type: "text", text: JSON.stringify(structured) }] };
}
