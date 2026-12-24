import { prisma } from "@/lib/db/prisma";
import { growthFlag } from "./config";
import { moduleForPath, safeInternalPath } from "./attribution";
import { linkSignup, trackEvent } from "./events";
import { offerCrmTrial } from "@/lib/crm/trial";

/**
 * marketingConsent gates email. `stopAll` (the unsubscribe link) also stops in-app
 * lifecycle messages; opting in again clears it.
 */
export async function setMarketingConsent(userId: string, consent: boolean, source: string, opts: { stopAll?: boolean } = {}) {
  const now = new Date();
  const unsubscribedAt = consent ? null : opts.stopAll ? now : undefined;
  await prisma.growthProfile.upsert({
    where: { userId },
    create: { userId, marketingConsent: consent, consentAt: now, consentSource: source, unsubscribedAt: unsubscribedAt ?? null },
    update: { marketingConsent: consent, consentAt: now, consentSource: source, ...(unsubscribedAt !== undefined ? { unsubscribedAt } : {}) },
  });
  await trackEvent({ name: consent ? "consent_granted" : "consent_revoked", userId, metadata: { source } });
}

/**
 * Runs after a new account is created. Returns the module page to send the
 * user to when they signed up from a module campaign (contextual onboarding
 * replaces the general /welcome wizard), or null to keep the existing flow.
 * A plan picked during signup keeps its checkout flow.
 */
export async function onAccountCreated(userId: string, anonId: string | null | undefined, requestedPath: unknown, opts: { selectedPlan?: string; marketingConsent?: boolean; crmOffer?: string | null; crmSmsConsent?: boolean } = {}): Promise<string | null> {
  // From /lp/crm straight into the CRM, with its free trial. Kept apart from the rest: a tracking failure must not cost the visitor the trial.
  const crmPath = !opts.selectedPlan && typeof requestedPath === "string" && /^\/crm(\?|$)/.test(requestedPath) ? safeInternalPath(requestedPath) : null;
  const trial = crmPath ? await offerCrmTrial(userId, opts.crmOffer).catch((e) => { console.error("[crm-trial] offer failed:", e instanceof Error ? e.message : e); return false; }) : false;
  if (trial && opts.crmSmsConsent === true) await prisma.crmTrial.update({ where: { userId }, data: { smsConsentAt: new Date() } });
  if (trial) await prisma.user.update({ where: { id: userId }, data: { onboardingDone: true } });
  try {
    const intended = safeInternalPath(typeof requestedPath === "string" ? requestedPath : null);
    await linkSignup(userId, anonId, intended);
    if (opts.marketingConsent === true) await setMarketingConsent(userId, true, "signup");
    // A visitor on their way to pay goes straight back to the package they chose.
    if (intended && /^\/(plans|payments|checkout)([/?]|$)/.test(intended)) return intended;
    const moduleId = intended ? moduleForPath(intended.split("?")[0]) : null;
    if (!intended || !moduleId || opts.selectedPlan || !(await growthFlag("smart_onboarding_enabled"))) return trial ? crmPath : null;
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { onboardingDone: true } }),
      prisma.growthProfile.update({ where: { userId }, data: { onboardingState: "contextual", intendedModule: moduleId } }),
    ]);
    return intended;
  } catch (e) {
    console.error("[growth] onAccountCreated failed:", e instanceof Error ? e.message : e);
    return trial ? crmPath : null;
  }
}
