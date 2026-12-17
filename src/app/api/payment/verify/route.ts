import {releaseFailedPromotion} from "@/lib/billing/releasePromotion";
import { GROWTH_MODULES, moduleEntry } from "@/lib/growth/modules";
import {publicAppUrl} from "@/lib/utils/publicAppUrl";
export const dynamic = "force-dynamic";

import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { verifyPayment } from "@/lib/payment/zarinpal";
import { sendPaymentConfirmEmail } from "@/lib/email/resend";
import { settleVerifiedPayment } from "@/lib/payment/reviewBankPayment";
import { REFERRAL_BONUS_CREDITS } from "@/lib/utils/credits";
import { findPaymentById, activatePlanForPayment } from "@/lib/repositories/paymentRepository";
import { grantReferralReward } from "@/lib/utils/referralWallet";
import { logError } from "@/lib/logging/errorLog";
import { closeAbandonedGatewayOrder } from "@/lib/payment/adminLifecycle";
import { notifyPaymentSms } from "@/lib/sms/events";

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const status   = searchParams.get("Status");
  const authority = searchParams.get("Authority");
  const paymentId = searchParams.get("paymentId");

  const appUrl = publicAppUrl();
  const resultPath=(p:{plan:string;entitlementSnapshot?:string|null})=>{try{const path=JSON.parse(p.entitlementSnapshot||"{}").returnPath;if(["/chat","/fitness/credits","/fitness/marketplace","/video-factory","/voice-studio"].includes(path))return path;const mod=GROWTH_MODULES.find(m=>m.paths[0]===path||moduleEntry(m)===path);if(mod)return moduleEntry(mod);}catch{}return p.plan.startsWith("CREDITS_")?"/credits":"/plans";};

  function resultUrl(p:{plan:string;entitlementSnapshot?:string|null}, status:string, ref?:string){
    const dedicated = ["VF_AUTO_10","VF_ECONOMY_10","GAMING_SHORTS_3"].includes(p.plan);
    const url = new URL(dedicated ? "/video-factory" : resultPath(p),appUrl);
    url.searchParams.set("payment",status);
    if(dedicated)url.searchParams.set("plan",p.plan);
    if(p.plan==="GAMING_SHORTS_3")url.searchParams.set("service","gaming");
    if(ref)url.searchParams.set("ref",ref);
    return url.toString();
  }
  // Credit top-ups redirect back to /credits instead of /plans -- resolved
  // up front from paymentId (works even for the early failure paths, before
  // the row's own `plan` field has been loaded below).
  const failureRedirect = async () => {
    const p = paymentId ? await findPaymentById(paymentId).catch(() => null) : null;
    return p?resultUrl(p,"failed"):`${appUrl}/plans?payment=failed`;
  };

  if (status !== "OK" || !authority || !paymentId) {
    // Cancelled or failed at the gateway: close the order so buying again gets a fresh link.
    if (authority && paymentId) await closeAbandonedGatewayOrder(paymentId, authority);
    return NextResponse.redirect(await failureRedirect());
  }

  const payment = await findPaymentById(paymentId);

  if (!payment || payment.gateway !== "zarinpal" || payment.authority !== authority || !["PENDING","SUCCESS"].includes(payment.status)) {
    return NextResponse.redirect(await failureRedirect());
  }

  if(payment.status==="SUCCESS")return NextResponse.redirect(resultUrl(payment,"success"));

  const result = await verifyPayment({ authority, amount: payment.amount });

  if (!result.ok) {
    const failed=await prisma.payment.updateMany({where:{id:paymentId,status:"PENDING",authority},data:{status:"FAILED"}});
    if(failed.count)void notifyPaymentSms(paymentId);
    if(JSON.parse(payment.entitlementSnapshot||"{}").quote?.bonus)await releaseFailedPromotion(paymentId);
    return NextResponse.redirect(await failureRedirect());
  }

  const snapshot=JSON.parse(payment.entitlementSnapshot||"{}");
  if(snapshot.credits!=null){
    const applied=await settleVerifiedPayment(payment.id,authority,result.refId||"");
    if(applied&&payment.user.email)sendPaymentConfirmEmail(payment.user.email,payment.user.name||"کاربر",payment.plan,payment.amount,result.refId||"").catch(err=>logError({source:"/api/payment/verify",error:err,userId:payment.userId}));
    return NextResponse.redirect(resultUrl(payment,"success",String(result.refId||"")));
  }

  // Success — activate plan. TEAM credits are pooled on a Team row, not on
  // User.credits directly — see src/lib/utils/teamCredits.ts.
  // Credit top-up purchases dispatch on the "CREDITS_<tierId>" prefix (same
  // idiom as CRM_*/VOICE_*) and look up their tier instead of a Package.
  const isCreditTopup = payment.plan.startsWith("CREDITS_");
  const planInfo = isCreditTopup
    ? await prisma.creditPricingTier.findUnique({ where: { id: payment.plan.slice("CREDITS_".length) } })
        .then((tier) => (tier ? { credits: tier.creditsAmount, days: 0 } : undefined))
    : await prisma.package.findUnique({ where: { planCode: payment.plan } })
        .then((pkg) => (pkg ? { credits: pkg.credits, days: pkg.duration, crmSeatLimit: pkg.crmSeatLimit, teamSeatLimit: pkg.teamSeatLimit } : undefined));
  await activatePlanForPayment(payment, result.refId || "", authority, planInfo);
  void notifyPaymentSms(payment.id);

  // Wallet discount is debited inside activatePlanForPayment's claim
  // transaction, so a replayed callback can never deduct it twice.

  // Referral reward — first paid purchase by a referred user grants a credit
  // bonus to the referred user and a wallet commission (% of the purchase,
  // admin-configurable) to the referrer. Guarded by referralRewarded so a
  // plan renewal (a second successful payment) never grants it twice.
  if (payment.user.referredBy) {
    await grantReferralReward(payment.userId, payment.user.referredBy, REFERRAL_BONUS_CREDITS, payment.amount, payment.id)
      .catch((err) => logError({ source: "/api/payment/verify (referral reward)", error: err, userId: payment.userId }));
  }

  // Send confirmation email -- a credit top-up isn't a "subscription", so it
  // gets a friendly "N credits" label instead of the raw internal plan string.
  if (payment.user.email) {
    const emailPlanLabel = isCreditTopup ? `${planInfo?.credits ?? ""} اعتبار`.trim() : payment.plan;
    sendPaymentConfirmEmail(
      payment.user.email,
      payment.user.name || "کاربر",
      emailPlanLabel,
      payment.amount,
      result.refId || ""
    ).catch((err) => logError({ source: "/api/payment/verify (confirmation email)", error: err, level: "warn", userId: payment.userId }));
  }

  return NextResponse.redirect(resultUrl(payment,"success",String(result.refId||"")));
}
