import { prisma } from "@/lib/db/prisma";
import { GA_EVENT_MAP, growthToGa, paymentToGa, type GaEvent } from "./gaEvents";

/** Verified events not older than this are forwarded; older ones are left out rather than sent late. */
const WINDOW_MS = 3 * 86400000;

export async function pendingGaEvents(userId: string): Promise<GaEvent[]> {
  const since = new Date(Date.now() - WINDOW_MS);
  const [account, rows, payments, delivered] = await Promise.all([
    prisma.user.findUnique({ where: { id: userId }, select: { authProvider: true } }),
    prisma.growthEvent.findMany({ where: { userId, name: { in: Object.keys(GA_EVENT_MAP) }, createdAt: { gte: since } }, select: { id: true, name: true, moduleId: true, metadata: true }, orderBy: { createdAt: "asc" }, take: 20 }),
    prisma.payment.findMany({ where: { userId, status: "SUCCESS", createdAt: { gte: since } }, select: { id: true, plan: true, gateway: true, status: true, amount: true, transferMinor: true, transferCurrency: true }, orderBy: { createdAt: "asc" }, take: 20 }),
    prisma.analyticsDelivery.findMany({ where: { userId, createdAt: { gte: new Date(Date.now() - WINDOW_MS - 86400000) } }, select: { key: true } }),
  ]);
  const done = new Set(delivered.map((d) => d.key));
  const events = [
    ...rows.map((r) => growthToGa({ ...r, authProvider: account?.authProvider })),
    ...payments.map((p) => paymentToGa(p)),
  ].filter((e): e is GaEvent => !!e && !done.has(e.key));
  return events;
}
