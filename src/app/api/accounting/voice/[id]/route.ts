export const dynamic = "force-dynamic";
import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { inventoryAccess as financeAccess, fail } from "@/lib/inventory/access";
import { executeVoiceDraft, type ConfirmInput } from "@/lib/accounting/voiceCommand";
import { bizScope } from "@/lib/accounting/scope";
import { tri } from "@/lib/i18n/tri";

const ERRORS: Record<string, [string, string, string]> = {
  NOT_FOUND: ["پیش‌نویس پیدا نشد", "Draft not found", "Entwurf nicht gefunden"],
  ALREADY_HANDLED: ["این پیش‌نویس قبلاً ثبت یا رد شده است", "This draft was already confirmed or rejected", "Dieser Entwurf wurde bereits bearbeitet"],
  CHEQUE_DUPLICATE: ["چکی با همین شماره قبلاً ثبت شده است", "A cheque with this number already exists", "Ein Scheck mit dieser Nummer existiert bereits"],
  CURRENCY_MISMATCH: ["ارز پرداخت با ارز فاکتور یکی نیست", "The payment currency differs from the invoice currency", "Währung passt nicht zur Rechnung"],
  INVOICE_NOT_FOUND: ["فاکتور پیدا نشد", "Invoice not found", "Rechnung nicht gefunden"],
  EXPENSE_FX_RATE_UNAVAILABLE: ["نرخ تبدیل ارز امروز در دسترس نیست؛ ثبت انجام نشد", "No exchange rate for today; nothing was posted", "Kein Wechselkurs; nichts gebucht"],
};

/** { action: "confirm", fields } posts the reviewed draft once; { action: "reject" } discards it. */
export async function PUT(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const { id } = await props.params;
  const a = await financeAccess(req);
  if ("error" in a) return a.error;
  const b = await req.json().catch(() => ({}));
  if (b.action === "reject") {
    const r = await prisma.accountingAiProposal.updateMany({ where: { id, workspaceUserId: a.scope.workspaceUserId, ...bizScope(a.scope.businessId), type: "voice_action", status: "pending" }, data: { status: "rejected", reviewedBy: a.user.id, reviewedAt: new Date() } });
    return r.count ? NextResponse.json({ ok: true }) : fail(tri(a.lang, ...ERRORS.ALREADY_HANDLED), 409);
  }
  if (b.action !== "confirm") return fail("Invalid action");
  const raw = (b.fields && typeof b.fields === "object" ? b.fields : {}) as Record<string, unknown>;
  const s = (v: unknown, n: number) => (typeof v === "string" ? v.trim().slice(0, n) || null : v === null ? null : undefined);
  const edits: ConfirmInput = {
    amount: typeof raw.amount === "number" ? raw.amount : raw.amount === null ? null : undefined,
    currency: s(raw.currency, 3) as string | null | undefined, date: s(raw.date, 10) as string | null | undefined,
    accountCode: s(raw.accountCode, 10) as string | null | undefined, invoiceId: s(raw.invoiceId, 40) as string | null | undefined,
    vendorId: s(raw.vendorId, 40) as string | null | undefined, propertyId: s(raw.propertyId, 40) as string | null | undefined, partyName: s(raw.partyName, 120) as string | null | undefined,
    chequeNumber: s(raw.chequeNumber, 40) as string | null | undefined, dueDate: s(raw.dueDate, 10) as string | null | undefined,
    bankName: s(raw.bankName, 80) as string | null | undefined, description: s(raw.description, 300) as string | null | undefined,
  };
  try {
    const r = await executeVoiceDraft(a.scope, id, edits, a.user.id);
    if (!r.ok) return NextResponse.json({ error: tri(a.lang, "چند مورد هنوز کامل نیست", "Some details are still missing", "Einige Angaben fehlen"), missing: r.missing }, { status: 422 });
    return NextResponse.json(r);
  } catch (e) {
    const code = e instanceof Error ? e.message.split(":")[0] : "";
    const m = ERRORS[code];
    if (m) return fail(tri(a.lang, ...m), code === "NOT_FOUND" ? 404 : 409);
    if (code === "PAYMENT_REFUSED") return fail(tri(a.lang, "این پرداخت با ماندهٔ فاکتور جور نیست", "This payment does not fit the invoice balance", "Zahlung passt nicht zum Rechnungssaldo"), 409);
    throw e;
  }
}
