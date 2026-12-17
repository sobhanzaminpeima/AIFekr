/**
 * Demo data for a presentation account: customers, products, deals, invoices (some paid),
 * projects, tasks, vendors, expenses linked to existing properties and cheques — written
 * through the same functions the app uses, so the ledger and reports are consistent.
 *
 * Usage: DEMO_USER_ID=... [DEMO_BUSINESS_ID=...] node seed-demo-business.cjs
 * Runs once per account (SiteSetting demo_seed_<userId>); everything it creates is tagged "demo".
 */
import { prisma } from "@/lib/db/prisma";
import { createInvoiceWithNumber, computeInvoiceTotals } from "@/lib/repositories/crmInvoiceRepository";
import { recordInvoicePayment } from "@/lib/crm/recordInvoicePayment";
import { postIssued } from "@/lib/crm/invoiceLedger";
import { ensureDefaultChartOfAccounts } from "@/lib/accounting/chartOfAccounts";
import { createExpense, payExpense } from "@/lib/accounting/expenses";
import { postChequeEvent } from "@/lib/accounting/cheques";
import { createPipelineFromTemplate } from "@/lib/repositories/crmRepository";

const userId = process.env.DEMO_USER_ID!;
const businessId = process.env.DEMO_BUSINESS_ID || null;
const biz = businessId ? { businessId } : {};
const day = (n: number) => new Date(Date.now() + n * 86_400_000);

async function main() {
  if (!userId) throw new Error("DEMO_USER_ID missing");
  const marker = `demo_seed_${userId}`;
  if (await prisma.siteSetting.findUnique({ where: { key: marker } })) { console.log("already seeded"); return; }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { id: true } });
  const scope = { workspaceUserId: user.id, businessId };

  // ── Customers ──
  const people = [
    { name: "James Whitmore", company: "Whitmore Family Office", email: "james.whitmore@example.com", phone: "+44 7700 900123", status: "customer", source: "referral", notes: "Bought a 2+1 at Courtyard Platinum; looking for a second unit to rent out." },
    { name: "Sara Ahmadi", company: null, email: "sara.ahmadi@example.com", phone: "+90 533 812 4471", status: "customer", source: "instagram", notes: "Investor from Tehran, prefers sea view, budget £150–200k." },
    { name: "Mehmet Yılmaz", company: "Yılmaz İnşaat", email: "mehmet@yilmaz-insaat.example", phone: "+90 548 310 2290", status: "lead", source: "website", notes: "Interested in Golf Resort Phase 3, wants payment plan." },
    { name: "Elena Petrova", company: null, email: "elena.petrova@example.com", phone: "+7 916 555 0142", status: "lead", source: "website", notes: "Relocating with family, 3 bedrooms near a school in Kyrenia." },
    { name: "Reza Karimi", company: "Karimi Trading LLC", email: "reza.karimi@example.com", phone: "+971 50 412 7788", status: "customer", source: "referral", notes: "Dubai-based; buys off-plan, resells at completion." },
    { name: "Anna Müller", company: null, email: "anna.mueller@example.de", phone: "+49 151 2345 6789", status: "lead", source: "facebook", notes: "Retirement home, ground floor with garden." },
    { name: "David Cohen", company: "Cohen Holiday Lets", email: "david@cohenlets.example", phone: "+44 7911 123456", status: "customer", source: "referral", notes: "Manages 6 holiday lets; uses our rental management service." },
  ];
  const contacts = [];
  for (const p of people) contacts.push(await prisma.crmContact.create({ data: { userId, ...biz, ...p, tags: "demo", lastContact: day(-Math.floor(Math.random() * 20)) } }));

  // ── Products / services ──
  const catalog = [
    { name: "Property viewing tour (half day)", sku: "SRV-TOUR", price: 150, unit: "tour", description: "Guided viewing of up to 5 properties with transport." },
    { name: "Legal & title deed assistance", sku: "SRV-LEGAL", price: 1200, unit: "case", description: "Contract review, permission to purchase and title deed transfer." },
    { name: "Rental management (monthly)", sku: "SRV-RENT", price: 180, unit: "month", description: "Guest handling, cleaning coordination and monthly owner statement." },
    { name: "Furniture pack — 2+1 apartment", sku: "PKG-FURN-21", price: 6500, unit: "pack", description: "Complete furniture and appliances for a two-bedroom apartment." },
    { name: "Professional photography & video", sku: "SRV-PHOTO", price: 350, unit: "listing", description: "Photos, drone shots and a 60-second video for listings." },
    { name: "Annual maintenance contract", sku: "SRV-MAINT", price: 900, unit: "year", description: "Air-conditioning service, pool check and two inspections a year." },
    { name: "Airport transfer", sku: "SRV-TRANSFER", price: 60, unit: "trip", description: "Ercan airport pick-up or drop-off." },
  ];
  const products = [];
  for (const c of catalog) products.push(await prisma.crmProduct.create({ data: { userId, ...biz, ...c, taxRate: 0 } }));

  // ── Deals on the existing pipeline ──
  let pipeline = await prisma.crmPipeline.findFirst({ where: { userId, ...biz }, include: { stages: { orderBy: { order: "asc" } } } });
  if (!pipeline) { await createPipelineFromTemplate(userId, "real-estate", true, businessId); pipeline = await prisma.crmPipeline.findFirst({ where: { userId, ...biz }, include: { stages: { orderBy: { order: "asc" } } } }); }
  const stages = pipeline!.stages;
  const deals = [
    { c: 0, title: "Second unit — Natulux 1+1", value: 214000, stage: Math.min(3, stages.length - 1), prob: 70 },
    { c: 1, title: "Sea-view apartment — Querencia Long Beach", value: 156000, stage: Math.min(2, stages.length - 1), prob: 50 },
    { c: 2, title: "Golf Resort Phase 3 — payment plan", value: 185000, stage: 1 % stages.length, prob: 30 },
    { c: 3, title: "Family home near Kyrenia", value: 240000, stage: 0, prob: 20 },
    { c: 4, title: "Off-plan bundle — Sky Sakarya x2", value: 270000, stage: stages.length - 1, prob: 100 },
    { c: 6, title: "Rental management — 6 units", value: 12960, stage: Math.min(2, stages.length - 1), prob: 60 },
  ];
  const dealRows = [];
  for (const d of deals) dealRows.push(await prisma.crmDeal.create({ data: { userId, ...biz, contactId: contacts[d.c].id, pipelineId: pipeline!.id, stageId: stages[d.stage].id, title: d.title, value: d.value, currency: "GBP", probability: d.prob, expectedCloseDate: day(15 + d.c * 9), commissionRate: 3, commissionAmount: Math.round(d.value * 0.03) } }));

  // ── Invoices: two paid, one partly paid, two sent (one overdue), one quote ──
  const invoices: { c: number; items: [number, number][]; due: number; pay?: number; send?: boolean; quote?: boolean; currency: string }[] = [
    { c: 0, items: [[1, 1], [3, 1]], due: -20, pay: 1, currency: "GBP" },
    { c: 4, items: [[1, 2], [4, 2]], due: -10, pay: 1, currency: "GBP" },
    { c: 6, items: [[2, 6], [5, 6]], due: 10, pay: 0.5, currency: "GBP" },
    { c: 1, items: [[0, 1], [6, 2]], due: -5, send: true, currency: "GBP" },
    { c: 2, items: [[1, 1]], due: 20, send: true, currency: "EUR" },
    { c: 3, items: [[0, 1], [4, 1]], due: 30, quote: true, currency: "GBP" },
  ];
  for (const iv of invoices) {
    const items = iv.items.map(([pi, qty]) => ({ productId: products[pi].id, description: products[pi].name, quantity: qty, unitPrice: products[pi].price, taxRate: 0 }));
    const { itemsData, subtotal, taxTotal } = computeInvoiceTotals(items);
    const inv = await createInvoiceWithNumber(userId, { ...biz, contact: { connect: { id: contacts[iv.c].id } }, subtotal, taxTotal, discount: 0, total: subtotal + taxTotal, dueDate: day(iv.due), kind: iv.quote ? "quote" : "invoice", currency: iv.currency, notes: "demo", items: { create: itemsData } }, 5, businessId, undefined, iv.quote ? "QUO" : "INV");
    if (iv.pay) {
      const r = await recordInvoicePayment(scope, userId, inv.id, { amount: Math.round(inv.total * iv.pay * 100) / 100, method: "bank_transfer", paidAt: day(iv.due + 3), reference: "demo" });
      if ("refused" in r) console.log("payment refused", inv.invoiceNumber, r.refused);
    } else if (iv.send) {
      const sent = await prisma.crmInvoice.update({ where: { id: inv.id }, data: { status: iv.due < 0 ? "overdue" : "sent" } });
      await postIssued(scope, sent);
    }
  }

  // ── Projects and tasks ──
  const projects = [
    { name: "Natulux handover & snagging", status: "active", c: 0, description: "Snag list, utilities transfer and key handover." },
    { name: "Cohen Lets — onboarding 6 units", status: "active", c: 6, description: "Photos, listings, cleaning schedule and owner statements." },
    { name: "Sky Sakarya resale campaign", status: "planning", c: 4, description: "Re-list two completed units with new photos and pricing." },
    { name: "Title deed transfer — Courtyard Platinum", status: "completed", c: 0, description: "Permission to purchase approved; deed transferred." },
    { name: "Golf Resort viewing trip", status: "planning", c: 2, description: "Two-day trip with show apartment and site visit." },
  ];
  for (const p of projects) await prisma.crmProject.create({ data: { userId, ...biz, contactId: contacts[p.c].id, name: p.name, status: p.status, description: p.description, startDate: day(-15), endDate: day(30) } });
  const tasks = ["Send payment plan to Mehmet", "Book viewing for Elena (Saturday)", "Follow up Sara on Querencia offer", "Collect passport copies from Reza", "Schedule photographer for Cohen units", "Chase overdue invoice — Sara Ahmadi", "Prepare owner statement for November"];
  for (const [i, t] of tasks.entries()) await prisma.crmTask.create({ data: { userId, ...biz, contactId: contacts[i % contacts.length].id, title: t, dueDate: day(i - 2), status: i === 6 ? "done" : "pending", completedAt: i === 6 ? day(-1) : null } });

  // ── Vendors, expenses on real properties, cheques ──
  await ensureDefaultChartOfAccounts(userId);
  const expenseAccounts = await prisma.accountingAccount.findMany({ where: { workspaceUserId: userId, ...biz, type: "expense" }, select: { code: true, name: true }, orderBy: { code: "asc" } });
  const acc = (re: RegExp) => (expenseAccounts.find((a) => re.test(a.name)) || expenseAccounts[0]).code;
  const vendorNames = [["Kyrenia Clean Co.", "+90 533 100 2030"], ["Northern Power Electric", "+90 392 815 0000"], ["Bluewater Pool Services", "+90 548 220 1144"], ["Ercan Transfers", "+90 533 777 6655"], ["Lefkoşa Furniture House", "+90 392 227 3311"], ["Cyprus Lens Studio", "+90 542 880 1212"]];
  const vendors = [];
  for (const [name, phone] of vendorNames) vendors.push(await prisma.accountingVendor.create({ data: { workspaceUserId: userId, ...biz, name, phone, notes: "demo" } }));
  const props = await prisma.property.findMany({ where: { userId, ...biz }, select: { id: true, title: true }, orderBy: { createdAt: "asc" }, take: 7 });
  const expenses: [number, number, string, number, string, RegExp][] = [
    [0, 0, "Deep cleaning after guest checkout", 2400, "TRY", /clean|maint|repair|نظافت|تعمیر/i],
    [1, 1, "Electricity bill — November", 3100, "TRY", /util|electric|آب|برق/i],
    [2, 2, "Pool chemicals and service", 1800, "TRY", /maint|repair|تعمیر|نگهداری/i],
    [3, 3, "Airport transfers for buyers", 120, "GBP", /travel|transport|سفر|حمل/i],
    [4, 4, "Replacement sofa bed", 450, "GBP", /furn|equip|office|اثاث|تجهیزات/i],
    [5, 5, "Listing photography — 3 units", 300, "GBP", /market|advert|تبلیغ|بازاریابی/i],
    [0, 6, "Cleaning supplies", 1000, "TRY", /clean|supplies|نظافت|ملزومات/i],
  ];
  for (const [vi, pi, description, amount, currency, re] of expenses) {
    const e = await createExpense({ workspaceUserId: userId, businessId: businessId ?? undefined, vendorId: vendors[vi].id, propertyId: props[pi % Math.max(props.length, 1)]?.id, kind: "cash_expense", accountCode: acc(re), amount, currency, description, expenseDate: day(-pi * 3 - 1) });
    if (e.status === "approved") await payExpense(e.id, userId, scope).catch((err) => console.log("pay skipped", description, err instanceof Error ? err.message : err));
  }
  const cheques = [
    { direction: "received", number: "CH-204518", bankName: "İş Bankası", amount: 25000, currency: "GBP", due: 12, partyName: "Mehmet Yılmaz", contactId: contacts[2].id },
    { direction: "received", number: "CH-204519", bankName: "İş Bankası", amount: 25000, currency: "GBP", due: 42, partyName: "Mehmet Yılmaz", contactId: contacts[2].id },
    { direction: "received", number: "CH-771203", bankName: "Ziraat Bankası", amount: 18000, currency: "EUR", due: 5, partyName: "Reza Karimi", contactId: contacts[4].id },
    { direction: "issued", number: "CH-900114", bankName: "Garanti BBVA", amount: 3500, currency: "GBP", due: 20, partyName: "Lefkoşa Furniture House", vendorId: vendors[4].id },
    { direction: "issued", number: "CH-900115", bankName: "Garanti BBVA", amount: 45000, currency: "TRY", due: 9, partyName: "Kyrenia Clean Co.", vendorId: vendors[0].id },
  ];
  for (const c of cheques) {
    const { due, ...rest } = c;
    const row = await prisma.accountingCheque.create({ data: { workspaceUserId: userId, ...biz, ...rest, issueDate: day(-3), dueDate: day(due), createdBy: userId, note: "demo" } });
    await postChequeEvent(row, "registered", "pending", userId).catch((err) => console.log("cheque post skipped", c.number, err instanceof Error ? err.message : err));
  }

  await prisma.siteSetting.create({ data: { key: marker, value: new Date().toISOString() } });
  console.log("seeded", { contacts: contacts.length, products: products.length, deals: dealRows.length, invoices: invoices.length, projects: projects.length, tasks: tasks.length, vendors: vendors.length, expenses: expenses.length, cheques: cheques.length, propertiesUsed: props.map((p) => p.title) });
}

main().then(() => prisma.$disconnect()).catch(async (e) => { console.error(e); await prisma.$disconnect(); process.exit(1); });
