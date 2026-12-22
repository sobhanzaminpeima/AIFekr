import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuth, unauthorizedResponse } from "@/lib/auth/middleware";
import { rateLimit } from "@/lib/utils/rateLimit";
import { bootstrap, saveProject, deleteProject, ownedProject, ownedGeneration, enqueueSpeech, cancelGeneration, audioUrl, localAudio, voiceScope, publicGeneration, savePreset, deletePreset } from "@/lib/voice-studio/service";
import { VoiceError } from "@/lib/voice-studio/domain";
import { publicVoiceCode } from "@/lib/voice-studio/errors";
import { prisma } from "@/lib/db/prisma";
import { boundedJson } from "@/lib/voice-studio/request";
import { randomUUID } from "node:crypto";
import { publicAppUrl } from "@/lib/utils/publicAppUrl";
/** Browser id for the free-sample limit (lib/voice-studio/service trialSamplesUsed); set on the first visit. */
const DEVICE_COOKIE = "aifekr_did";
const deviceOf = (req: NextRequest) => { const v = req.cookies.get(DEVICE_COOKIE)?.value; return v && /^[0-9a-f-]{36}$/.test(v) ? v : null; };
import { classifyFailure, recordGenerationFailed, recordGenerationStarted } from "@/lib/growth/generation";
export const dynamic = "force-dynamic";
function failure(e: unknown) { return NextResponse.json({ code: e instanceof VoiceError ? publicVoiceCode(e.code) : e instanceof z.ZodError ? "INVALID_INPUT" : "VOICE_STUDIO_UNAVAILABLE" }, { status: e instanceof VoiceError ? e.status : e instanceof z.ZodError ? 400 : 503 }); }
export async function GET(req: NextRequest) { const user = await requireAuth(req); if (!user)
    return unauthorizedResponse(req); try {
    const id = req.nextUrl.searchParams.get("audio");
    const download = req.nextUrl.searchParams.get("download") === "1";
    if (id && req.nextUrl.searchParams.get("stream") === "1") {
        const bytes = await localAudio(user.id, id);
        if (!bytes) return NextResponse.json({ code: "AUDIO_EXPIRED_OR_UNAVAILABLE" }, { status: 410 });
        return new NextResponse(new Uint8Array(bytes), { headers: { "Content-Type": "audio/mpeg", "Content-Length": String(bytes.length), "Cache-Control": "private, no-store", ...(download ? { "Content-Disposition": `attachment; filename="aifekr-${id.replace(/[^a-zA-Z0-9-]/g, "")}.mp3"` } : {}) } });
    }
    // Audio on the server's disk (R2 fallback) is served by this route instead of a signed R2 link.
    if (id && await localAudio(user.id, id).catch(() => null)) {
        const own = new URL("/api/voice-studio", publicAppUrl()); own.searchParams.set("audio", id); own.searchParams.set("stream", "1"); if (download) own.searchParams.set("download", "1");
        if (req.nextUrl.searchParams.get("format") === "json") return NextResponse.json({ url: own.toString() }, { headers: { "Cache-Control": "private, no-store" } });
        return NextResponse.redirect(own, { headers: { "Cache-Control": "private, no-store" } });
    }
    // The native app fetches with redirects disabled, so it asks for the signed link as JSON.
    if (id && req.nextUrl.searchParams.get("format") === "json")
        return NextResponse.json({ url: await audioUrl(user.id, id, req.nextUrl.searchParams.get("download") === "1") }, { headers: { "Cache-Control": "private, no-store" } });
    if (id)
        return NextResponse.redirect(await audioUrl(user.id, id, req.nextUrl.searchParams.get("download") === "1"), { headers: { "Cache-Control": "private, no-store" } });
    const projectId = req.nextUrl.searchParams.get("project");
    if (projectId) {
        await ownedProject(user.id, projectId);
        return NextResponse.json({ generations: (await prisma.voiceStudioGeneration.findMany({ where: { projectId, ...await voiceScope(user.id), deletedAt: null }, orderBy: { createdAt: "desc" }, take: 100 })).map(publicGeneration) }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const device = deviceOf(req) ?? randomUUID();
    const res = NextResponse.json(await bootstrap(user.id, device), { headers: { "Cache-Control": "private, no-store" } });
    if (!deviceOf(req)) res.cookies.set(DEVICE_COOKIE, device, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 2 * 365 * 86400 });
    return res;
}
catch (e) {
    return failure(e);
} }
export async function POST(req: NextRequest) {
    const user = await requireAuth(req);
    if (!user)
        return unauthorizedResponse(req);
    // Origin guards cookie sessions against CSRF; the native app sends a bearer token and no cookie.
    const origin = req.headers.get("origin"), nativeApp = !req.cookies.get("token") && /^Bearer \S+$/i.test(req.headers.get("authorization") || "");
    if (!nativeApp && origin !==(process.env.NODE_ENV === "production" ? "https://aifekr.com" : req.nextUrl.origin))
        return NextResponse.json({ code: "INVALID_ORIGIN" }, { status: 403 });
    if (Number(req.headers.get("content-length")) > 1000000)
        return NextResponse.json({ code: "PAYLOAD_TOO_LARGE" }, { status: 413 });
    if (!rateLimit(`voice-studio:${user.id}`, 30, 60000).allowed)
        return NextResponse.json({ code: "RATE_LIMIT" }, { status: 429 });
    try {
        const body = await boundedJson(req);
        const action = z.enum(["save", "generate", "cancel", "deleteProject", "deleteAudio", "savePreset", "deletePreset"]).parse(body.action);
        if (action === "savePreset") {
            const input = z.object({ action: z.literal("savePreset"), name: z.string().trim().min(1).max(100), voiceId: z.string().max(100), modelId: z.string().max(100), settings: z.unknown() }).strict().parse(body);
            return NextResponse.json({ presets: await savePreset(user.id, input) });
        }
        if (action === "save") {
            const input = z.object({ action: z.literal("save"), id: z.string().max(100).optional(), name: z.string().trim().min(1).max(120), text: z.string().max(400000), language: z.string().regex(/^[a-z]{2,3}(?:-[A-Za-z]{2,4})?$/), archive: z.boolean().optional(), duplicate: z.boolean().optional() }).strict().parse(body);
            return NextResponse.json({ project: await saveProject(user.id, input) });
        }
        if (action === "generate") {
            const input = z.object({ action: z.literal("generate"), projectId: z.string().max(100), segmentIndex: z.number().int().min(0).max(500), voiceId: z.string().regex(/^[a-zA-Z0-9_-]{1,100}$/), modelId: z.string().max(100), idempotencyKey: z.string().uuid(), settings: z.unknown().optional() }).strict().parse(body);
            void recordGenerationStarted(user.id, "voice");
            try {
                return NextResponse.json({ generation: publicGeneration(await enqueueSpeech(user.id, input, deviceOf(req))) });
            }
            catch (e) {
                // A refusal (plan, credits, limits) is a failed attempt; the worker records the real outcome of a queued one.
                if (e instanceof VoiceError) void recordGenerationFailed(user.id, "voice", classifyFailure(e.status, { code: e.code }) ?? "provider");
                throw e;
            }
        }
        const input = z.object({ action: z.string(), id: z.string().max(100) }).strict().parse(body);
        if (action === "deletePreset")
            return NextResponse.json({ presets: await deletePreset(user.id, input.id) });
        if (action === "cancel")
            return NextResponse.json({ generation: publicGeneration(await cancelGeneration(user.id, input.id)) });
        if (action === "deleteProject")
            return NextResponse.json(await deleteProject(user.id, input.id));
        const row = await ownedGeneration(user.id, input.id);
        if (!["READY", "FAILED", "CANCELLED"].includes(row.status))
            throw new VoiceError("JOB_NOT_FINAL");
        await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { deletedAt: new Date(), text: "" } });
        return NextResponse.json({ deleted: true });
    }
    catch (e) {
        return failure(e);
    }
}
