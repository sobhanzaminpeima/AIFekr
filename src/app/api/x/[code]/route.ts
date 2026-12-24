export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { rateLimit } from "@/lib/utils/rateLimit";
import { stopTrialSms } from "@/lib/crm/trialSms";

/** The short stop link in the CRM trial SMS. Opening it only asks; phones and scanners fetch links by themselves. */
const page = (title: string, body: string, status = 200) => new NextResponse(`<!doctype html><html lang="fa" dir="rtl"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title></head><body style="font-family:system-ui,Tahoma,sans-serif;background:#17191d;color:#fff;display:grid;place-items:center;min-height:100vh;margin:0;padding:16px;box-sizing:border-box"><main style="max-width:440px;background:#292d33;border:1px solid #363b42;border-radius:18px;padding:28px;text-align:center"><h1 style="font-size:20px;color:#ff8a3d">${title}</h1><p style="line-height:1.9">${body}</p></main></body></html>`, { status, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store" } });

export async function GET() {
  return page("لغو پیامک‌های AIFekr", `دیگر پیامک راهنما، یادآوری و تبلیغ از AIFekr نگیرید؟ پیامک‌های ضروری حساب و پرداخت همچنان می‌آیند.<form method="post"><button style="background:#ff6b00;color:#17191d;border:0;border-radius:12px;padding:12px 22px;font:inherit;font-weight:700;cursor:pointer">بله، لغو کن</button></form>`);
}
export async function POST(req: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const ip = req.headers.get("x-real-ip") || req.headers.get("x-forwarded-for")?.split(",")[0] || "unknown";
  if (!rateLimit(`sms-stop:${ip}`, 20, 60_000).allowed) return page("کمی بعد دوباره امتحان کنید", "درخواست‌ها زیاد بود.", 429);
  return await stopTrialSms((await params).code)
    ? page("لغو شد", "دیگر این پیامک‌ها را از AIFekr دریافت نمی‌کنید.")
    : page("لینک معتبر نیست", "این لینک لغو معتبر نیست.", 404);
}
