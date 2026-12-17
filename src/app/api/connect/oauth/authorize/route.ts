export const dynamic = "force-dynamic";
// OAuth consent for AIFekr Connect. Runs on the AIFekr origin with the normal session cookie; the user sees the
// client, workspace and each permission, and can approve or decline. CSRF: double-submit token + same-origin check.
import { randomBytes, timingSafeEqual } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { requireAuth } from "@/lib/auth/middleware";
import { prisma } from "@/lib/db/prisma";
import { resolveCrmWorkspace } from "@/lib/crm/workspace";
import { CONNECT_SCOPES, connectEnabled, issuer } from "@/lib/connect/config";
import { notFound } from "@/lib/connect/http";
import { OAuthError, issueCode, redirectWith, validateAuthorize, type AuthorizeRequest } from "@/lib/connect/oauth";

const CSRF = "connect_csrf";
const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

function langOf(req: NextRequest): "fa" | "en" {
  const c = req.cookies.get("lang")?.value;
  if (c === "fa" || c === "en") return c;
  return (req.headers.get("accept-language") || "").toLowerCase().startsWith("fa") ? "fa" : "en";
}

function page(lang: "fa" | "en", title: string, body: string, status = 200, setCookie?: string) {
  const dir = lang === "fa" ? "rtl" : "ltr";
  const html = `<!doctype html><html lang="${lang}" dir="${dir}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${esc(title)}</title>
<style>:root{color-scheme:dark light}body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#17191D;color:#EDEEF0;font:15px/1.8 system-ui,-apple-system,"Vazirmatn",Tahoma,sans-serif}
main{width:min(460px,92vw);background:#292D33;border:1px solid #3a3f47;border-radius:20px;padding:26px}h1{font-size:20px;margin:0 0 6px}.brand{color:#FF6B00;font-weight:800;font-size:22px;margin-bottom:14px}
ul{padding-inline-start:20px;margin:8px 0 16px}li{margin:4px 0}.muted{color:#A9AEB6;font-size:13px}.ws{background:#1f2227;border-radius:12px;padding:10px 12px;margin:12px 0}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;padding:12px;border-radius:12px;border:1px solid #3a3f47;background:#1f2227;color:#EDEEF0;font:inherit;cursor:pointer}button.primary{background:#FF6B00;border-color:#FF6B00;color:#fff;font-weight:700}button:focus-visible{outline:3px solid #fff;outline-offset:2px}</style></head>
<body><main>${body}</main></body></html>`;
  const res = new NextResponse(html, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Content-Security-Policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self' https://chatgpt.com; frame-ancestors 'none'" } });
  if (setCookie) res.cookies.set(CSRF, setCookie, { httpOnly: true, secure: issuer().startsWith("https://"), sameSite: "lax", path: "/api/connect/oauth/authorize", maxAge: 900 });
  return res;
}

function errorPage(lang: "fa" | "en", e: OAuthError) {
  const t = lang === "fa" ? "اتصال انجام نشد" : "Could not connect";
  return page(lang, t, `<div class="brand">AIFekr</div><h1>${t}</h1><p class="muted">${esc(e.description)}</p>`, 400);
}

async function workspaceName(businessId: string | null) {
  if (!businessId) return null;
  return (await prisma.businessWorkspace.findUnique({ where: { id: businessId }, select: { name: true } }))?.name ?? null;
}

function consent(lang: "fa" | "en", req: AuthorizeRequest, q: URLSearchParams, userName: string, ws: string | null, csrf: string) {
  const fa = lang === "fa";
  const hidden = [...q.entries()].map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`).join("");
  const perms = req.scopes.map((s) => `<li>${esc(CONNECT_SCOPES[s][lang])}</li>`).join("");
  const title = fa ? `اتصال ${req.clientName} به AIFekr` : `Connect ${req.clientName} to AIFekr`;
  return page(lang, title, `<div class="brand">AIFekr</div><h1>${esc(title)}</h1>
<p class="muted">${fa ? `وارد شده به‌عنوان <bdi>${esc(userName)}</bdi>` : `Signed in as <bdi>${esc(userName)}</bdi>`}</p>
<div class="ws">${fa ? "فضای کاری" : "Workspace"}: <strong><bdi>${esc(ws ?? (fa ? "فضای شخصی" : "Personal workspace"))}</bdi></strong><div class="muted">${fa ? "برای اتصال فضای کاری دیگر، اول آن را در AIFekr فعال کنید و دوباره وصل شوید." : "To connect another workspace, switch to it in AIFekr first, then connect again."}</div></div>
<p>${fa ? `<bdi>${esc(req.clientName)}</bdi> اجازه می‌خواهد:` : `<bdi>${esc(req.clientName)}</bdi> is asking to:`}</p><ul>${perms}</ul>
<p class="muted">${fa ? "این اتصال هیچ پیامی برای مشتریان نمی‌فرستد، چیزی منتشر نمی‌کند و از اعتبار شما خرج نمی‌کند. هر وقت بخواهید از تنظیمات AIFekr لغوش کنید." : "This connection never messages your clients, publishes anything or spends your credits. You can revoke it any time in AIFekr settings."}</p>
<form method="post">${hidden}<input type="hidden" name="csrf" value="${esc(csrf)}"><div class="row"><button class="primary" name="decision" value="allow" autofocus>${fa ? "اجازه می‌دهم" : "Allow"}</button><button name="decision" value="deny">${fa ? "رد" : "Decline"}</button></div></form>`, 200, csrf);
}

export async function GET(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  const lang = langOf(req);
  const q = req.nextUrl.searchParams;
  let ar: AuthorizeRequest;
  try { ar = await validateAuthorize(q); } catch (e) { if (e instanceof OAuthError) return errorPage(lang, e); throw e; }
  const user = await requireAuth(req);
  if (!user) {
    const back = `/api/connect/oauth/authorize?${q.toString()}`;
    return NextResponse.redirect(new URL(`/login?redirect=${encodeURIComponent(back)}`, issuer()), 302);
  }
  const ws = await resolveCrmWorkspace(user.id);
  return consent(lang, ar, q, user.name || user.email || "", await workspaceName(ws.businessId), randomBytes(24).toString("hex"));
}

export async function POST(req: NextRequest) {
  if (!connectEnabled()) return notFound();
  const lang = langOf(req);
  const origin = req.headers.get("origin");
  if (origin && origin !== issuer()) return errorPage(lang, new OAuthError("invalid_request", "Cross-site request blocked"));
  const form = new URLSearchParams(await req.text());
  const a = Buffer.from(form.get("csrf") || ""), b = Buffer.from(req.cookies.get(CSRF)?.value || "");
  if (!a.length || a.length !== b.length || !timingSafeEqual(a, b)) return errorPage(lang, new OAuthError("invalid_request", lang === "fa" ? "نشست منقضی شد؛ دوباره از ChatGPT وصل شوید." : "Session expired; start the connection again from ChatGPT."));
  const q = new URLSearchParams([...form.entries()].filter(([k]) => k !== "csrf" && k !== "decision"));
  let ar: AuthorizeRequest;
  try { ar = await validateAuthorize(q); } catch (e) { if (e instanceof OAuthError) return errorPage(lang, e); throw e; }
  const user = await requireAuth(req);
  if (!user) return NextResponse.redirect(new URL(`/login?redirect=${encodeURIComponent(`/api/connect/oauth/authorize?${q.toString()}`)}`, issuer()), 303);
  const done = (url: string) => { const r = NextResponse.redirect(url, 303); r.cookies.delete({ name: CSRF, path: "/api/connect/oauth/authorize" }); return r; };
  if (form.get("decision") !== "allow") return done(redirectWith(ar.redirectUri, { error: "access_denied", state: ar.state }));
  const ws = await resolveCrmWorkspace(user.id);
  const code = await issueCode(ar, user.id, ws.businessId);
  return done(redirectWith(ar.redirectUri, { code, state: ar.state }));
}
