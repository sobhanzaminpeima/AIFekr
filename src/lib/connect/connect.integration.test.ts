import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { NextRequest } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken } from "@/lib/auth/jwt";
import { POST as register } from "@/app/api/connect/oauth/register/route";
import { GET as authorizeGet, POST as authorizePost } from "@/app/api/connect/oauth/authorize/route";
import { POST as token } from "@/app/api/connect/oauth/token/route";
import { POST as revoke } from "@/app/api/connect/oauth/revoke/route";
import { POST as mcp } from "@/app/api/connect/mcp/route";
import { GET as prm } from "@/app/.well-known/oauth-protected-resource/[[...path]]/route";
import { GET as asm } from "@/app/.well-known/oauth-authorization-server/route";
import { DELETE as revokeGrant } from "@/app/api/connect/grants/[id]/route";

// Synthetic data only. RUN_BANK_INTEGRATION=1 DATABASE_URL=file:./vitest.db npx vitest run src/lib/connect
describe.runIf(process.env.RUN_BANK_INTEGRATION === "1")("AIFekr Connect (OAuth + MCP)", () => {
  const ISS = "https://aifekr.test";
  const REDIRECT = "https://chatgpt.com/connector_platform_oauth_redirect";
  const RESOURCE = `${ISS}/api/connect/mcp`;
  const users: string[] = [], orgs: string[] = [];
  const b64 = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const cookie = (uid: string) => `token=${signToken({ userId: uid, role: "USER", plan: "FREE" })}`;

  async function tenant() {
    const u = await prisma.user.create({ data: { name: "Syn Agent", email: `cx-${randomUUID()}@test.invalid` } });
    users.push(u.id);
    const org = await prisma.organization.create({ data: { name: "Org", slug: `cx-${randomUUID()}`, ownerId: u.id } });
    orgs.push(org.id);
    const biz = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Syn Realty", slug: `cx-${randomUUID()}` } });
    await prisma.organizationMember.create({ data: { organizationId: org.id, userId: u.id, role: "OWNER", allBusinesses: true } });
    await prisma.user.update({ where: { id: u.id }, data: { activeBusinessId: biz.id } });
    return { u, biz };
  }

  async function client() {
    const r = await register(new NextRequest(`${ISS}/api/connect/oauth/register`, { method: "POST", body: JSON.stringify({ client_name: "ChatGPT", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }) }));
    expect(r.status).toBe(201);
    return (await r.json()).client_id as string;
  }

  /** Runs consent as the given user; returns the redirect Location. */
  async function consent(uid: string, clientId: string, scope: string, decision = "allow", challenge?: string) {
    const verifier = b64(randomBytes(40));
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, scope, state: "st-1", code_challenge: challenge ?? b64(createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", resource: RESOURCE });
    const g = await authorizeGet(new NextRequest(`${ISS}/api/connect/oauth/authorize?${q}`, { headers: { cookie: cookie(uid) } }));
    expect(g.status).toBe(200);
    const csrf = (await g.text()).match(/name="csrf" value="([0-9a-f]+)"/)![1];
    const form = new URLSearchParams(q); form.set("csrf", csrf); form.set("decision", decision);
    const p = await authorizePost(new NextRequest(`${ISS}/api/connect/oauth/authorize`, { method: "POST", headers: { cookie: `${cookie(uid)}; connect_csrf=${csrf}`, origin: ISS, "content-type": "application/x-www-form-urlencoded" }, body: form.toString() }));
    expect(p.status).toBe(303);
    return { location: new URL(p.headers.get("location")!), verifier };
  }

  async function exchange(params: Record<string, string>) {
    return token(new NextRequest(`${ISS}/api/connect/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(params).toString() }));
  }

  async function connect(uid: string, scope = "account:read crm:read crm:tasks:write realestate:read") {
    const clientId = await client();
    const { location, verifier } = await consent(uid, clientId, scope);
    const code = location.searchParams.get("code")!;
    const r = await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier, resource: RESOURCE });
    expect(r.status).toBe(200);
    const t = await r.json();
    return { clientId, access: t.access_token as string, refresh: t.refresh_token as string, code, verifier };
  }

  let rpcId = 0;
  async function rpc(access: string, method: string, params?: unknown) {
    const r = await mcp(new NextRequest(RESOURCE, { method: "POST", headers: { authorization: `Bearer ${access}`, "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpcId, method, params }) }));
    return { status: r.status, body: r.status === 200 ? await r.json() : null, headers: r.headers };
  }
  const call = async (access: string, name: string, args: unknown = {}) => (await rpc(access, "tools/call", { name, arguments: args })).body.result.structuredContent;

  let A: Awaited<ReturnType<typeof tenant>>, B: Awaited<ReturnType<typeof tenant>>;
  let aContact: string, aProperty: string, bContact: string;
  beforeAll(async () => {
    if (process.env.DATABASE_URL !== "file:./vitest.db") throw Error("Isolated DB required");
    Object.assign(process.env, { CONNECT_ENABLED: "true", CONNECT_ISSUER: ISS });
    A = await tenant(); B = await tenant();
    const old = new Date(Date.now() - 40 * 86400000);
    aContact = (await prisma.crmContact.create({ data: { userId: A.u.id, businessId: A.biz.id, name: "Lead A1", phone: "+90000000001", status: "lead", source: "instagram", createdAt: old } })).id;
    await prisma.crmContact.create({ data: { userId: A.u.id, businessId: A.biz.id, name: "Lead A2", status: "customer", source: "referral" } });
    aProperty = (await prisma.property.create({ data: { userId: A.u.id, businessId: A.biz.id, title: "Syn Villa", listingType: "sell", price: BigInt(250000), currency: "GBP", address: "1 Secret Street", city: "Kyrenia", bedrooms: 3, status: "available" } })).id;
    bContact = (await prisma.crmContact.create({ data: { userId: B.u.id, businessId: B.biz.id, name: "Lead B1", status: "lead" } })).id;
  });
  afterAll(async () => {
    const ids = [...users];
    await prisma.crmTask.deleteMany({ where: { userId: { in: ids } } });
    await prisma.property.deleteMany({ where: { userId: { in: ids } } });
    await prisma.crmContact.deleteMany({ where: { userId: { in: ids } } });
    const grants = await prisma.connectGrant.findMany({ where: { userId: { in: ids } }, select: { id: true, clientId: true } });
    await prisma.connectPreview.deleteMany({ where: { userId: { in: ids } } });
    await prisma.connectAudit.deleteMany({ where: { userId: { in: ids } } });
    await prisma.connectAuthCode.deleteMany({ where: { userId: { in: ids } } });
    await prisma.connectGrant.deleteMany({ where: { userId: { in: ids } } });
    await prisma.connectClient.deleteMany({ where: { id: { in: grants.map((g) => g.clientId) } } });
    await prisma.organization.deleteMany({ where: { id: { in: orgs } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
  });

  it("publishes metadata and challenges unauthenticated MCP calls", async () => {
    const meta = await (await prm()).json();
    expect(meta.resource).toBe(RESOURCE);
    expect(meta.authorization_servers).toEqual([ISS]);
    const as = await (await asm()).json();
    expect(as.code_challenge_methods_supported).toEqual(["S256"]);
    expect(as.authorization_response_iss_parameter_supported).toBe(true);
    const r = await mcp(new NextRequest(RESOURCE, { method: "POST", body: "{}" }));
    expect(r.status).toBe(401);
    expect(r.headers.get("www-authenticate")).toContain(`resource_metadata="${ISS}/.well-known/oauth-protected-resource/api/connect/mcp"`);
  });

  it("is completely off when CONNECT_ENABLED is not true", async () => {
    process.env.CONNECT_ENABLED = "false";
    try { expect((await prm()).status).toBe(404); expect((await mcp(new NextRequest(RESOURCE, { method: "POST", body: "{}" }))).status).toBe(404); }
    finally { process.env.CONNECT_ENABLED = "true"; }
  });

  it("rejects non-allowlisted redirect URIs and confidential clients at registration", async () => {
    const bad = await register(new NextRequest(`${ISS}/x`, { method: "POST", body: JSON.stringify({ redirect_uris: ["https://evil.example/cb"] }) }));
    expect(bad.status).toBe(400);
    const conf = await register(new NextRequest(`${ISS}/x`, { method: "POST", body: JSON.stringify({ redirect_uris: [REDIRECT], token_endpoint_auth_method: "client_secret_basic" }) }));
    expect(conf.status).toBe(400);
  });

  it("enforces PKCE, single-use codes, redirect binding and iss in the redirect", async () => {
    const clientId = await client();
    const { location, verifier } = await consent(A.u.id, clientId, "crm:read");
    expect(location.origin + location.pathname).toBe(REDIRECT);
    expect(location.searchParams.get("iss")).toBe(ISS);
    expect(location.searchParams.get("state")).toBe("st-1");
    const code = location.searchParams.get("code")!;
    expect((await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: b64(randomBytes(40)) })).status).toBe(400);
    expect((await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: "https://chatgpt.com/connector/oauth/other", code_verifier: verifier })).status).toBe(400);
    expect((await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier })).status).toBe(200);
    expect((await exchange({ grant_type: "authorization_code", code, client_id: clientId, redirect_uri: REDIRECT, code_verifier: verifier })).status).toBe(400);
  });

  it("declining consent returns access_denied, and a bad CSRF token is refused", async () => {
    const clientId = await client();
    const { location } = await consent(A.u.id, clientId, "crm:read", "deny");
    expect(location.searchParams.get("error")).toBe("access_denied");
    expect(location.searchParams.get("code")).toBeNull();
    const q = new URLSearchParams({ response_type: "code", client_id: clientId, redirect_uri: REDIRECT, code_challenge: "a".repeat(43), code_challenge_method: "S256", csrf: "aa", decision: "allow" });
    const r = await authorizePost(new NextRequest(`${ISS}/api/connect/oauth/authorize`, { method: "POST", headers: { cookie: `${cookie(A.u.id)}; connect_csrf=bb` }, body: q.toString() }));
    expect(r.status).toBe(400);
  });

  it("lists tools with explicit annotations and per-tool scopes", async () => {
    const { access } = await connect(A.u.id);
    const init = await rpc(access, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(init.body.result.serverInfo.name).toBe("aifekr");
    const tools = (await rpc(access, "tools/list")).body.result.tools as { name: string; annotations: Record<string, boolean>; securitySchemes: unknown[] }[];
    expect(tools.map((t) => t.name)).toContain("get_crm_overview");
    for (const t of tools) {
      for (const k of ["readOnlyHint", "destructiveHint", "openWorldHint"]) expect(typeof t.annotations[k]).toBe("boolean");
      expect(t.securitySchemes.length).toBe(1);
    }
  });

  it("CRM overview and leads reconcile with the workspace data and hide contact details", async () => {
    const { access } = await connect(A.u.id);
    const ov = await call(access, "get_crm_overview", { days: 365 });
    expect(ov.status).toBe("ok");
    expect(ov.new_contacts_by_status).toEqual({ lead: 1, customer: 1 });
    const leads = await call(access, "list_crm_leads", { limit: 10 });
    expect(leads.leads).toHaveLength(2);
    expect(JSON.stringify(leads)).not.toContain("+90000000001");
    const fu = await call(access, "get_crm_followup_candidates", { inactive_days: 14 });
    expect(fu.candidates.map((c: { contact_id: string }) => c.contact_id)).toContain(aContact);
  });

  it("property tools never return the street address and refuse other tenants' IDs", async () => {
    const a = await connect(A.u.id);
    const s = await call(a.access, "get_property_summary", { property_id: aProperty });
    expect(s.property.price).toBe("250000");
    expect(JSON.stringify(s)).not.toContain("Secret Street");
    const b = await connect(B.u.id);
    const leak = await call(b.access, "get_property_summary", { property_id: aProperty });
    expect(leak.error.code).toBe("not_found");
    const cmp = await call(b.access, "compare_properties", { property_ids: [aProperty, "nope"] });
    expect(cmp.properties).toHaveLength(0);
  });

  it("follow-up tasks: preview → create exactly once, tenant-checked, never on another tenant's contact", async () => {
    const { access } = await connect(A.u.id);
    const before = await prisma.crmTask.count({ where: { userId: A.u.id } });
    const pv = await call(access, "preview_crm_followup_tasks", { tasks: [{ contact_id: aContact, title: "Call back about villa", due_date: "2026-12-10" }, { contact_id: bContact, title: "Cross-tenant" }] });
    expect(pv.will_create).toHaveLength(1);
    expect(pv.skipped).toEqual([{ contact_id: bContact, reason: "not_found" }]);
    expect(await prisma.crmTask.count({ where: { userId: A.u.id } })).toBe(before);
    const [r1, r2] = await Promise.all([call(access, "create_crm_followup_tasks", { preview_id: pv.preview_id }), call(access, "create_crm_followup_tasks", { preview_id: pv.preview_id })]);
    expect(r1.count).toBe(1);
    expect(r2.count).toBe(1);
    expect(await prisma.crmTask.count({ where: { userId: A.u.id } })).toBe(before + 1);
    expect(await prisma.crmTask.count({ where: { userId: B.u.id } })).toBe(0);
    const dup = await call(access, "preview_crm_followup_tasks", { tasks: [{ contact_id: aContact, title: "call back about villa" }] });
    expect(dup.skipped[0].reason).toBe("duplicate_open_task");
    const other = await connect(B.u.id);
    expect((await call(other.access, "create_crm_followup_tasks", { preview_id: pv.preview_id })).error.code).toBe("not_found");
  });

  it("expired previews are refused", async () => {
    const { access } = await connect(A.u.id);
    const pv = await call(access, "preview_crm_followup_tasks", { tasks: [{ contact_id: aContact, title: `Expiring ${randomUUID()}` }] });
    await prisma.connectPreview.update({ where: { id: pv.preview_id }, data: { expiresAt: new Date(Date.now() - 1000) } });
    expect((await call(access, "create_crm_followup_tasks", { preview_id: pv.preview_id })).error.code).toBe("quote_expired");
  });

  it("scope is enforced server-side and invalid input is rejected", async () => {
    const { access } = await connect(A.u.id, "account:read crm:read");
    expect((await call(access, "preview_crm_followup_tasks", { tasks: [{ contact_id: aContact, title: "x" }] })).error.code).toBe("scope_denied");
    expect((await call(access, "search_properties", {})).error.code).toBe("scope_denied");
    expect((await call(access, "list_crm_leads", { limit: 5000 })).error.code).toBe("invalid");
    expect((await call(access, "list_crm_leads", { userId: B.u.id })).error.code).toBe("invalid");
    expect((await call(access, "no_such_tool", {})).error.code).toBe("disabled");
  });

  it("insight tools: business health, finance, student and fitness are tenant-scoped and expose no private fields", async () => {
    const inv = await prisma.crmInvoice.create({ data: { userId: A.u.id, businessId: A.biz.id, contactId: aContact, invoiceNumber: `SYN-${randomUUID()}`, status: "sent", dueDate: new Date(Date.now() - 5 * 86400000), total: 900, currency: "GBP" } });
    const course = await prisma.studentCourse.create({ data: { userId: A.u.id, name: "Syn Algebra" } });
    await prisma.studentExam.create({ data: { userId: A.u.id, courseId: course.id, title: "Syn Midterm", examAt: new Date(Date.now() + 3 * 86400000) } });
    await prisma.fitnessProfile.upsert({ where: { userId: A.u.id }, create: { userId: A.u.id, age: 30, weightKg: 71.5, goal: "STRENGTH", limitations: "SYN-KNEE-INJURY", allergens: "SYN-PEANUT", consentAt: new Date() }, update: {} });
    const a = await connect(A.u.id, "account:read crm:read accounting:read student:read fitness:read realestate:read");
    const h = await call(a.access, "get_business_health", { days: 30 });
    expect(h.score).toBeLessThan(100);
    expect(h.findings.map((f: { id: string }) => f.id)).toEqual(expect.arrayContaining(["unanswered_leads", "overdue_invoices"]));
    expect(JSON.stringify(h)).not.toContain("+90000000001");
    const fin = await call(a.access, "get_financial_summary", {});
    expect(fin.overdue).toHaveLength(1);
    expect(fin.overdue[0].total).toBe(900);
    const st = await call(a.access, "get_student_overview", {});
    expect(st.upcoming_exams.map((e: { title: string }) => e.title)).toEqual(["Syn Midterm"]);
    const fit = await call(a.access, "get_fitness_overview", {});
    expect(fit.profile.goal).toBe("STRENGTH");
    const fs = JSON.stringify(fit);
    for (const secret of ["SYN-KNEE-INJURY", "SYN-PEANUT", "71.5"]) expect(fs).not.toContain(secret);
    const m = await call(a.access, "match_properties_to_client", { max_price: "300000", min_bedrooms: 3, city: "Kyrenia" });
    expect(m.matches[0].criteria_missed).toEqual([]);
    const b = await connect(B.u.id, "account:read crm:read accounting:read student:read fitness:read");
    expect((await call(b.access, "get_financial_summary", {})).overdue).toHaveLength(0);
    expect((await call(b.access, "get_student_overview", {})).upcoming_exams).toHaveLength(0);
    expect((await call(b.access, "get_fitness_overview", {})).profile).toBeNull();
    const narrow = await connect(A.u.id, "account:read crm:read");
    expect((await call(narrow.access, "get_financial_summary", {})).error.code).toBe("scope_denied");
    expect((await call(narrow.access, "get_student_overview", {})).error.code).toBe("scope_denied");
    await prisma.crmInvoice.delete({ where: { id: inv.id } });
    await prisma.studentExam.deleteMany({ where: { userId: A.u.id } });
    await prisma.studentCourse.delete({ where: { id: course.id } });
    await prisma.fitnessProfile.delete({ where: { userId: A.u.id } });
  });

  it("credit-based features are never run from here: the link tool sends the user to the site", async () => {
    const { access } = await connect(A.u.id);
    const r = await call(access, "get_aifekr_feature_link", { feature: "voice_studio" });
    expect(r.url).toBe(`${ISS}/voice-studio`);
    expect(r.requires_aifekr_credits).toBe(true);
    expect(r.runs_from_this_connection).toBe(false);
    expect(r.tell_the_user.fa).toContain("اعتبار");
    expect((await call(access, "get_aifekr_feature_link", { feature: "nope" })).error.code).toBe("invalid");
  });

  it("refresh tokens rotate; replaying an old one revokes the whole grant", async () => {
    const c = await connect(A.u.id);
    const r1 = await (await exchange({ grant_type: "refresh_token", refresh_token: c.refresh, client_id: c.clientId })).json();
    expect(r1.refresh_token).toBeTruthy();
    expect((await rpc(r1.access_token, "ping")).status).toBe(200);
    expect((await exchange({ grant_type: "refresh_token", refresh_token: c.refresh, client_id: c.clientId })).status).toBe(400);
    expect((await rpc(r1.access_token, "ping")).status).toBe(401);
    expect((await exchange({ grant_type: "refresh_token", refresh_token: r1.refresh_token, client_id: c.clientId })).status).toBe(400);
  });

  it("revoking from AIFekr settings or RFC 7009 stops the next call; others cannot revoke my grant", async () => {
    const c = await connect(A.u.id);
    const grant = await prisma.connectGrant.findFirstOrThrow({ where: { userId: A.u.id, revokedAt: null }, orderBy: { createdAt: "desc" } });
    const foreign = await revokeGrant(new NextRequest(`${ISS}/x`, { method: "DELETE", headers: { cookie: cookie(B.u.id) } }), { params: Promise.resolve({ id: grant.id }) });
    expect(foreign.status).toBe(404);
    expect((await rpc(c.access, "ping")).status).toBe(200);
    const mine = await revokeGrant(new NextRequest(`${ISS}/x`, { method: "DELETE", headers: { cookie: cookie(A.u.id) } }), { params: Promise.resolve({ id: grant.id }) });
    expect(mine.status).toBe(200);
    expect((await rpc(c.access, "ping")).status).toBe(401);
    const d = await connect(A.u.id);
    await revoke(new NextRequest(`${ISS}/x`, { method: "POST", body: new URLSearchParams({ token: d.refresh }).toString() }));
    expect((await rpc(d.access, "ping")).status).toBe(401);
  });

  it("a Connect token is not accepted as an AIFekr session, and a workspace switch is refused", async () => {
    const c = await connect(A.u.id);
    const { requireAuth } = await import("@/lib/auth/middleware");
    expect(await requireAuth(new NextRequest(`${ISS}/api/crm/contacts`, { headers: { authorization: `Bearer ${c.access}`, cookie: `token=${c.access}` } }))).toBeNull();
    const org = await prisma.organization.findFirstOrThrow({ where: { ownerId: A.u.id } });
    const other = await prisma.businessWorkspace.create({ data: { organizationId: org.id, name: "Second", slug: `cx-${randomUUID()}` } });
    await prisma.user.update({ where: { id: A.u.id }, data: { activeBusinessId: other.id } });
    try { expect((await call(c.access, "list_crm_leads", {})).error.code).toBe("tenant_forbidden"); }
    finally { await prisma.user.update({ where: { id: A.u.id }, data: { activeBusinessId: A.biz.id } }); }
  });
});
