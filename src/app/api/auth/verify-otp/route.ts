export const dynamic = "force-dynamic";

import { signupCredits } from "@/lib/credits/freeCredits";
import { PHONE_SIGNUP_OFF, phoneSignupEnabled } from "@/lib/auth/phoneSignup";
import { getServerLang } from "@/lib/i18n/server";
import { createUser } from "@/lib/repositories/userRepository";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { signToken, signRefreshToken, CRM_OFFER_COOKIE } from "@/lib/auth/jwt";
import { rateLimit } from "@/lib/utils/rateLimit";
import { onAccountCreated } from "@/lib/growth/signup";
import { ANON_COOKIE } from "@/lib/growth/attribution";

export async function POST(req: NextRequest) {
  try {
    const { phone, code,entry,redirect: requestedRedirect } = await req.json();

    if (!phone || !code) {
      return NextResponse.json({ error: "اطلاعات ناقص است" }, { status: 400 });
    }

    // A 4-digit OTP is only 10,000 combinations — without this, it's
    // brute-forceable in a handful of minutes. Capped per phone number.
    const limit = rateLimit(`verify-otp:${phone}`, 5, 10 * 60 * 1000);
    if (!limit.allowed) {
      return NextResponse.json({ error: "تعداد تلاش‌های نامعتبر بیش از حد مجاز — کمی صبر کنید" }, { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } });
    }

    const otpRecord = await prisma.otpCode.findFirst({
      where: {
        phone,
        code,
        used: false,
        expiresAt: { gte: new Date() },
      },
      orderBy: { createdAt: "desc" },
    });

    if (!otpRecord) {
      return NextResponse.json({ error: "کد تأیید اشتباه یا منقضی است" }, { status: 400 });
    }

    // Mark OTP as used
    await prisma.otpCode.update({
      where: { id: otpRecord.id },
      data: { used: true },
    });

    // Find or create user
    let user = await prisma.user.findUnique({ where: { phone } });
    let redirect: string | null = null;

    // Sign-up by mobile number is off for now (lib/auth/phoneSignup): only existing numbers log in.
    if (!user && !(await phoneSignupEnabled())) {
      return NextResponse.json({ error: PHONE_SIGNUP_OFF[await getServerLang()], code: "PHONE_SIGNUP_OFF" }, { status: 404 });
    }
    if (!user) {
      user = await createUser({
        phone,
        credits: await signupCredits(100),
        lastLoginAt: new Date(),
        ...(entry==="chat"?{chatOnly:true,onboardingDone:true}:{}),
      });
      const created = user;
      if (!user.chatOnly) redirect = await onAccountCreated(user.id, req.cookies.get(ANON_COOKIE)?.value, requestedRedirect, { crmOffer: req.cookies.get(CRM_OFFER_COOKIE)?.value });
      // After onAccountCreated: a CRM trial has its own first SMS.
      void import("@/lib/sms/welcome").then(m => m.sendWelcomeSms(created)).catch(() => {});
    } else {
      await prisma.user.update({
        where: { id: user.id },
        data: { lastLoginAt: new Date() },
      });
    }

    const payload = { userId: user.id, role: user.role, plan: user.plan };
    const token = signToken(payload);
    const refreshToken = signRefreshToken(payload);

    const response = NextResponse.json({ success: true, redirect, user: { id: user.id, name: user.name, role: user.role, plan: user.plan } });

    const secure = process.env.NODE_ENV === "production";

    response.cookies.set("token", token, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      maxAge: 7 * 24 * 60 * 60,
    });

    response.cookies.set("refresh_token", refreshToken, {
      httpOnly: true,
      secure,
      sameSite: "lax",
      maxAge: 30 * 24 * 60 * 60,
    });

    return response;
  } catch (error) {
    console.error("verify-otp error:", error);
    return NextResponse.json({ error: "خطای سرور" }, { status: 500 });
  }
}
