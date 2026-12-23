import { canUseTrade } from "@/lib/trade/http/guard";
import { tradeTier } from "@/lib/trade/plan";
import { NextRequest, NextResponse } from "next/server";
import { getServerLang } from "@/lib/i18n/server";
import { shellData, shellGate } from "@/lib/layout/platformShellData";
import { shellCopy } from "@/lib/layout/shellCopy";
import { sidebarAccess } from "@/lib/layout/sidebarAccess";
import { sidebarModel } from "@/lib/layout/sidebarModel";
import { interestOf, proTools } from "@/lib/navigation/proTools";
import { assistantFor } from "@/lib/chat/assistants";
import { standaloneMetadata } from "@/lib/seo/publicSeo";
import { chatCopy } from "@/lib/chat/chatCopy";
import { createCopy } from "@/lib/chat/createCopy";
import { characterCopy } from "@/lib/image/characterCopy";
import { voiceCopy } from "@/lib/voice-studio/voiceCopy";
import { factoryCopy } from "@/lib/video-factory/factoryCopy";
import { crmTrialState } from "@/lib/crm/trial";
import { crmCopy } from "@/lib/crm/crmCopy";
import { accountingCopy } from "@/lib/accounting/accountingCopy";
import { resolveCrmWorkspace, hasCrmAccess } from "@/lib/crm/workspace";
import { mediaPlanAccess, planNoticeCopy } from "@/lib/growth/planAccess";
import { onboardingCopy, onboardingView, usesLegacyWelcome } from "@/lib/growth/onboarding";
import { homeWorkspace } from "@/lib/growth/workspace";
import {creditsCopy} from "@/lib/billing/creditsCopy";
import { paymentsCopy } from "@/lib/payment/paymentsCopy";
import { prisma } from "@/lib/db/prisma";
import en from "@/lib/i18n/en";
import fa from "@/lib/i18n/fa";
import de from "@/lib/i18n/de";
import tr from "@/lib/i18n/tr";

// The music page offers its genres in the visitor's language (chat keeps its own list).
const MUSIC_PAGE_GENRES = { en: en.musicGeneratePage.genres, fa: fa.musicGeneratePage.genres, de: (de as typeof en).musicGeneratePage.genres, tr: tr.musicGeneratePage.genres };

export const dynamic = "force-dynamic";

/**
 * The signed-in app frame for the new design: the same gate (sign-in,
 * onboarding, FIT, chat-only) and the same sidebar and banner data as the
 * classic layout, plus the classic frame's wording. Only the caller's own data.
 */
export async function GET(req: NextRequest) {
  const path = (req.nextUrl.searchParams.get("path") || "/home").slice(0, 300);
  const route = path.split("?")[0];
  const fitnessPage = route === "/fitness" || route.startsWith("/fitness/");
  const profilePage = ["/settings","/credits","/wallet","/notifications"].includes(route) && process.env.UI_V2_PROFILE_ENABLED === "1";
  const gate = await shellGate(req.cookies.get("token")?.value, path, fitnessPage || profilePage);
  const noStore = { headers: { "Cache-Control": "no-store" } };
  if (gate.kind === "redirect") return NextResponse.json({ redirect: gate.to }, noStore);
  // /play and chat-only accounts keep the classic frame; the proxy never sends them here.
  if (gate.kind === "minimal" && !((route === "/play" && process.env.UI_V2_FINAL_MODULES_ENABLED === "1") || profilePage)) return NextResponse.json({ redirect: null, classicFrame: gate.frame }, noStore);
  const user = gate.user;
  const lang = await getServerLang();
  const data = await shellData(user, fitnessPage);
  const copy = shellCopy(lang);
  // The chat page's wording and options, and what its starters and photo limit depend on.
  // Chat and the create pages share the media options (styles, ratios, durations...).
  const bare = path.split("?")[0];
  const accountingPage = bare === "/accounting" || bare.startsWith("/accounting/");
  const accountingWorkspace = accountingPage ? await resolveCrmWorkspace(user.id) : null;
  // Plan purchases, student and fitness accounts keep the established wizard (classic, its checkout routing).
  if (bare === "/welcome" && await usesLegacyWelcome(user, new URLSearchParams(path.split("?")[1] ?? "").has("plan")))
    return NextResponse.json({ redirect: "/welcome/setup" + (path.includes("?") ? "?" + path.split("?")[1] : "") }, noStore);
  const chatPage = bare === "/chat" || bare.startsWith("/chat/") || /^\/assistants\/[^/]+$/.test(bare) || ["/create", "/gallery", "/image/gallery", "/image/generate", "/video/generate", "/music/generate"].includes(bare);
  const usage = await prisma.usageLog.findMany({ where: { userId: user.id, createdAt: { gte: new Date(Date.now() - 30 * 86400000) } }, orderBy: { createdAt: "desc" }, take: 300, select: { type: true, metadata: true } });
  // Every page: the sidebar shows real-estate tools only to real-estate businesses.
  const pack = user.industryPackId ? await prisma.industryPack.findUnique({ where: { id: user.industryPackId }, select: { slug: true } }) : null;
  // The goals picked in onboarding order the sidebar (presentation only, never access).
  const growth = await prisma.growthProfile.findUnique({ where: { userId: user.id }, select: { goals: true, objective: true } });
  const goals = (growth?.goals || growth?.objective || "").split(",").map((g) => g.trim()).filter(Boolean);
  return NextResponse.json({
    redirect: null,
    lang,
    // The dashboard layout keeps every app page out of search engines.
    metadata: standaloneMetadata(lang, { robots: { index: false, follow: false } }),
    user: {
      name: user.name, plan: user.plan, planName: copy.planNames[user.plan] ?? user.plan, role: user.role, accountType: user.accountType, industrySlug: pack?.slug ?? null, goals,
      credits: data.displayCredits, pendingPaymentCount: data.pendingPaymentCount, studentWorkspaceEnabled: data.studentWorkspaceEnabled, showFitness: data.showFitness, tradeEnabled: process.env.TRADE_MODULE_ENABLED === "1" && await canUseTrade({ userId: user.id, role: user.role }), tradeTier: tradeTier(user),
    },
    access: sidebarAccess(user),
    // Only on /crm: the free trial of /lp/crm (running, over, or refused), for the bar on top of the CRM.
    crmTrial: bare === "/crm" ? await crmTrialState(user) : null,
    // Only on /assistants/<type>: the assistant's name (its instructions stay on the server).
    assistant: /^\/assistants\/[^/]+$/.test(bare) ? { type: bare.split("/")[2], title: assistantFor(bare.split("/")[2], lang).title } : null,
    // Paid workspaces: open ones, and locked ones with the plan that opens them (suggestions follow the account's own usage).
    proTools: proTools(lang, user, interestOf(usage)),
    banners: { expired: data.expired, expiresAt: data.expiresAt ?? null, trial: data.showTrialBanner && user.trialEndsAt ? { endsAt: user.trialEndsAt.toISOString(), limited: user.trialLimited } : null },
    conversations: data.conversations.map((c) => ({ ...c, updatedAt: c.updatedAt.toISOString() })),
    copy,
    model: sidebarModel(lang),
    // Only on the voice studio: the classic studio's wording and error messages.
    voice: bare === "/voice-studio" || bare === "/voice" ? voiceCopy(lang) : null,
    // Only on the video factory: the classic factory's wording.
    factory: bare === "/video-factory" ? factoryCopy(lang) : null,
    // Only on the CRM: the classic CRM's wording and dictionary.
    crm: bare === "/crm" ? crmCopy(lang) : null,
    // Only on the accounting pages: the classic accounting pages' wording.
    accounting: accountingPage ? accountingCopy(lang) : null,
    accountingAccess: accountingWorkspace ? { allowed: hasCrmAccess(accountingWorkspace), restricted: accountingWorkspace.isAgentRestricted } : null,
    // Only on /payments: the classic payment history's wording.
    credits: bare === "/credits" || bare === "/fitness/credits" ? creditsCopy(lang) : null,
    payments: bare === "/payments" || bare === "/fitness/payments" ? paymentsCopy(lang) : null,
    // Only on /welcome: the onboarding answers, options and suggestions, and its wording.
    welcome: bare === "/welcome" ? { ...(await onboardingView(user)), copy: onboardingCopy(lang) } : null,
    // Only on /home: the saved goals (what comes first) and the optional invitation to set them.
    // Only on /home: the personalized workspace (main next step, suggested tools, recently opened tools) and the invitation.
    personal: bare === "/home" ? await homeWorkspace(user, { student: data.studentWorkspaceEnabled, fitness: data.showFitness }, lang) : null,
    chat: chatPage ? { ...chatCopy(lang), ...(bare === "/music/generate" ? { musicGenres: MUSIC_PAGE_GENRES[lang] } : {}), industrySlug: pack?.slug ?? null, create: createCopy(lang), characters: bare === "/image/generate" ? characterCopy(lang) : null, planAccess: { ...(await mediaPlanAccess(user)), notice: planNoticeCopy(lang) } } : null,
  }, noStore);
}
