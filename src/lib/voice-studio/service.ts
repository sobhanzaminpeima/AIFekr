import { createHash, randomUUID } from "node:crypto";
import { prisma } from "@/lib/db/prisma";
import type { VoiceStudioGeneration } from "@prisma/client";
import { resolveOrganizationContext } from "@/lib/organization/context";
import { effectivePlan } from "@/lib/auth/planGuard";
import { getAvailableCredits, reserveLoggedCredits, releaseLoggedCredits } from "@/lib/utils/teamCredits";
import { privateStorageConfigured, signedPrivateObject } from "@/lib/storage/r2";
import { isLocalKey, readLocalAudio } from "./localAudio";
import { voicePolicy } from "./config";
import { speechCatalog, voiceSettingsSchema } from "./provider";
import { VoiceError, creditsFor, graphemes, splitProject, estimatedSeconds, projectText, trialRemaining, effectivePolicy, type VoicePolicy } from "./domain";
import { trackEvent } from "@/lib/growth/events";
import { publicJobCode, publicVoiceCode } from "./errors";
import { providerPaused } from "@/lib/monitoring/providerHealth";
export async function voiceScope(userId: string) { const context = await resolveOrganizationContext(userId); return { userId, businessId: context?.businessId ?? null }; }
export type VoicePreset = {
    id: string;
    name: string;
    voiceId: string;
    modelId: string;
    settings: unknown;
};
async function presetKey(userId: string) { return `voiceStudioPresets:${userId}:${(await voiceScope(userId)).businessId || "personal"}`; }
export async function presetsFor(userId: string): Promise<VoicePreset[]> { const row = await prisma.siteSetting.findUnique({ where: { key: await presetKey(userId) } }); return row ? JSON.parse(row.value) : []; }
export async function savePreset(userId: string, preset: Omit<VoicePreset, "id">) { const list = await presetsFor(userId); if (list.length >= 20)
    throw new VoiceError("PRESET_LIMIT", 400); const settings = voiceSettingsSchema.parse(preset.settings); list.push({ ...preset, settings, id: randomUUID() }); const key = await presetKey(userId); await prisma.siteSetting.upsert({ where: { key }, create: { key, value: JSON.stringify(list) }, update: { value: JSON.stringify(list) } }); return list; }
export async function deletePreset(userId: string, id: string) { const key = await presetKey(userId), list = (await presetsFor(userId)).filter(p => p.id !== id); await prisma.siteSetting.upsert({ where: { key }, create: { key, value: JSON.stringify(list) }, update: { value: JSON.stringify(list) } }); return list; }
export async function ownedProject(userId: string, id: string) { const row = await prisma.voiceStudioProject.findFirst({ where: { id, ...await voiceScope(userId), deletedAt: null } }); if (!row)
    throw new VoiceError("PROJECT_NOT_FOUND", 404); return row; }
export async function ownedGeneration(userId: string, id: string) { const row = await prisma.voiceStudioGeneration.findFirst({ where: { id, ...await voiceScope(userId), deletedAt: null, project: { deletedAt: null } } }); if (!row)
    throw new VoiceError("AUDIO_NOT_FOUND", 404); return row; }
/** One rule for both the screen and enqueueSpeech: admins always, others only on an allowed plan. */
export function planAllowed(user: { role: string; plan: string; planExpiry: Date | null }, policy: Pick<VoicePolicy, "allowedPlans">) {
    return ["ADMIN", "SUPER_ADMIN"].includes(user.role) || policy.allowedPlans.includes(effectivePlan(user as Parameters<typeof effectivePlan>[0]));
}
/** planAllowed, or -- when the policy opens the studio to paying customers -- any account that has completed a purchase. */
export async function voiceAccess(userId: string, user: { role: string; plan: string; planExpiry: Date | null }, policy: Pick<VoicePolicy, "allowedPlans" | "paidAccess">) {
    if (planAllowed(user, policy)) return true;
    return policy.paidAccess && !!await prisma.payment.findFirst({ where: { userId, status: "SUCCESS" }, select: { id: true } });
}
const TRIAL_COUNTED = ["QUEUED", "RUNNING", "REVIEW", "READY", "DELETED"];
/**
 * Free samples used by this account, plus those other accounts already took
 * on the same device (browser cookie aifekr_did): signing in with a second
 * account on the same browser does not give new samples.
 */
async function trialSamplesUsed(db: Pick<typeof prisma, "voiceStudioGeneration" | "usageLog">, userId: string, device?: string | null) {
    const own = await db.voiceStudioGeneration.count({ where: { userId, status: { in: TRIAL_COUNTED }, pricingSnapshot: { contains: '"trialSample":true' } } });
    if (!device) return own;
    const logs = await db.usageLog.findMany({ where: { type: "voice_studio_trial", userId: { not: userId }, metadata: { contains: `"device":"${device}"` } }, select: { metadata: true }, take: 20 });
    const ids = logs.map((l) => { try { return String(JSON.parse(l.metadata || "{}").generationId || ""); } catch { return ""; } }).filter(Boolean);
    const others = ids.length ? await db.voiceStudioGeneration.count({ where: { id: { in: ids }, status: { in: TRIAL_COUNTED } } }) : 0;
    return own + others;
}
/** The voice studio's free samples for this account, counted exactly as generation enforces them (roadmap E4). */
export async function voiceTrialStatus(userId: string, device?: string | null) {
    const policy = await voicePolicy();
    const account = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, plan: true, planExpiry: true } });
    const planOk = await voiceAccess(userId, account, policy);
    const used = planOk ? 0 : await trialSamplesUsed(prisma, userId, device);
    return { enabled: policy.enabled && policy.trialGenerations > 0, total: policy.trialGenerations, remaining: trialRemaining(planOk, policy, used), maxSeconds: policy.trialMaxSeconds, coveredByPlan: planOk };
}
export async function bootstrap(userId: string, device?: string | null) { const policy = await voicePolicy();
    // Tell the screen up front whether this account may generate, so it can explain instead of failing on click.
    const account = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, plan: true, planExpiry: true } });
    const planOk = await voiceAccess(userId, account, policy), trialLeft = trialRemaining(planOk, policy, planOk ? 0 : await trialSamplesUsed(prisma, userId, device));
    const access = { planAllowed: planOk, trialRemaining: trialLeft, trialMaxSeconds: policy.trialMaxSeconds, storageReady: privateStorageConfigured() }; let catalog = null, catalogError: string | null = null; try {
    catalog = await speechCatalog();
}
catch (e) {
    catalogError = publicVoiceCode(e instanceof VoiceError ? e.code : "CATALOG_UNAVAILABLE");
} return { outage: await providerPaused("elevenlabs"), access, policy: { enabled: policy.enabled, paidAccess: policy.paidAccess, version: policy.version, maxCharacters: policy.maxCharacters, maxDurationSeconds: effectivePolicy(policy, trialLeft > 0).maxDurationSeconds, trialFree: policy.trialFree, creditsPerInterval: policy.creditsPerInterval, modelCreditsPerInterval: policy.modelCreditsPerInterval, billingInterval: policy.billingInterval, allowedModels: policy.allowedModels, allowedVoices: policy.allowedVoices }, catalog, catalogError, presets: await presetsFor(userId), credits: await getAvailableCredits(userId), projects: await prisma.voiceStudioProject.findMany({ where: { ...await voiceScope(userId), deletedAt: null }, orderBy: { updatedAt: "desc" }, take: 100 }) }; }
export async function saveProject(userId: string, input: {
    id?: string;
    name: string;
    text: string;
    language: string;
    archive?: boolean;
    duplicate?: boolean;
}) { const policy = await voicePolicy(); projectText(input.text, policy.maxCharacters); if (input.id) {
    const old = await ownedProject(userId, input.id);
    if (input.duplicate)
        return prisma.voiceStudioProject.create({ data: { ...await voiceScope(userId), name: input.name, text: input.text, language: input.language } });
    return prisma.voiceStudioProject.update({ where: { id: old.id }, data: { name: input.name, text: input.text, language: input.language, ...(input.archive !== undefined ? { archivedAt: input.archive ? new Date() : null } : {}) } });
} return prisma.voiceStudioProject.create({ data: { ...await voiceScope(userId), name: input.name, text: input.text, language: input.language } }); }
export async function deleteProject(userId: string, id: string) { const row = await ownedProject(userId, id); return prisma.$transaction(async (tx) => { if (await tx.voiceStudioGeneration.count({ where: { projectId: id, status: { in: ["QUEUED", "RUNNING", "REVIEW"] } } }))
    throw new VoiceError("PROJECT_HAS_PENDING_JOBS"); await tx.voiceStudioProject.update({ where: { id: row.id }, data: { deletedAt: new Date(), text: "" } }); await tx.voiceStudioGeneration.updateMany({ where: { projectId: id }, data: { deletedAt: new Date(), text: "" } }); return { deleted: true }; }); }
export type GenerationInput = {
    projectId: string;
    segmentIndex: number;
    voiceId: string;
    modelId: string;
    idempotencyKey: string;
    settings?: unknown;
};
export async function enqueueSpeech(userId: string, input: GenerationInput, device?: string | null) {
    const basePolicy = await voicePolicy();
    const blocked = await prisma.moduleRegistry.findUnique({ where: { key: "voice-studio" } });
    if (!basePolicy.enabled || blocked && ["disabled", "maintenance"].includes(blocked.status))
        throw new VoiceError("VOICE_STUDIO_DISABLED", 503);
    if (!privateStorageConfigured())
        throw new VoiceError("PRIVATE_STORAGE_REQUIRED", 503);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { role: true, plan: true, planExpiry: true } });
    const planOk = await voiceAccess(userId, user, basePolicy);
    // The locked check below follows idempotency lookup, so retrying the second
    // sample still returns its job after the allowance has been consumed.
    const policy = effectivePolicy(basePolicy, !planOk);
    const project = await ownedProject(userId, input.projectId);
    if (project.archivedAt)
        throw new VoiceError("PROJECT_ARCHIVED");
    projectText(project.text, policy.maxCharacters);
    const catalog = await speechCatalog(), model = catalog.models.find(m => m.id === input.modelId), voice = catalog.voices.find(v => v.id === input.voiceId);
    if (!model || !voice || !policy.allowedModels.includes(model.id) || policy.allowedVoices.length && !policy.allowedVoices.includes(voice.id))
        throw new VoiceError("VOICE_MODEL_NOT_APPROVED", 400);
    if (!model.languages.some(l => l.id === project.language))
        throw new VoiceError("LANGUAGE_NOT_SUPPORTED", 400);
    const settings = voiceSettingsSchema.parse(input.settings || {});
    if (settings.style !== undefined && !model.style || settings.use_speaker_boost !== undefined && !model.speakerBoost)
        throw new VoiceError("UNSUPPORTED_VOICE_SETTINGS", 400);
    if (model.id === "eleven_v3" && settings.stability !== undefined && ![0, .5, 1].includes(settings.stability))
        throw new VoiceError("UNSUPPORTED_STABILITY", 400);
    const segments = splitProject(project.text, project.language, policy.maxDurationSeconds, model.maxCharacters), text = segments[input.segmentIndex];
    if (!text)
        throw new VoiceError("INVALID_SEGMENT", 400);
    const inputHash = createHash("sha256").update(JSON.stringify({ text, voice: voice.id, model: model.id, language: project.language, settings, segment: input.segmentIndex, project: project.id })).digest("hex"), id = randomUUID(), reserved = !planOk && policy.trialFree ? 0 : creditsFor(policy.maxDurationSeconds, policy, model.id);
    const outage = await providerPaused("elevenlabs");
    return prisma.$transaction(async (tx) => {
        // Acquire SQLite's write lock before checking the shared lifetime allowance.
        await tx.user.update({where:{id:userId},data:{credits:{increment:0}}});
        const previous = await tx.voiceStudioGeneration.findUnique({ where: { userId_idempotencyKey: { userId, idempotencyKey: input.idempotencyKey } } });
        if (previous) {
            if (previous.inputHash !== inputHash)
                throw new VoiceError("IDEMPOTENCY_CONFLICT");
            return previous;
        }
        // The provider is known to be down: say so before any credit is reserved.
        if (outage)
            throw new VoiceError("VOICE_TEMPORARILY_UNAVAILABLE", 503);
        const currentProject = await tx.voiceStudioProject.findFirst({ where: { id: project.id, userId, businessId: project.businessId, deletedAt: null, archivedAt: null } });
        if (!currentProject)
            throw new VoiceError("PROJECT_NOT_FOUND", 404);
        if (currentProject.updatedAt.getTime() !== project.updatedAt.getTime())
            throw new VoiceError("PROJECT_CHANGED_RETRY");
        if (!planOk && trialRemaining(false, basePolicy, await trialSamplesUsed(tx, userId, device)) < 1)
            throw new VoiceError("PLAN_REQUIRED", 403);
        if (await tx.voiceStudioGeneration.count({ where: { userId, status: { in: ["QUEUED", "RUNNING", "REVIEW"] } } }) >= policy.maxPendingPerUser)
            throw new VoiceError("TOO_MANY_PENDING_JOBS", 429);
        if (await tx.voiceStudioGeneration.count({ where: { userId, createdAt: { gte: new Date(Date.now() - 86400000) } } }) >= policy.dailyJobs)
            throw new VoiceError("DAILY_QUOTA_REACHED", 429);
        const reservation = reserved === 0 ? {payerTeamId: null, mirroredAi: 0, usageLogId: (await tx.usageLog.create({data:{userId,type:"voice_studio_trial",credits:0,requestId:`voice:${id}:reserve`,metadata:JSON.stringify({generationId:id,trial:true,device:device||null})}})).id} : await reserveLoggedCredits(tx, userId, reserved, { type: "voice_studio", provider: "elevenlabs", model: model.id, requestId: `voice:${id}:reserve`, metadata: { generationId: id, pricingVersion: policy.version, kind: "RESERVATION", trial: !planOk } });
        if (!reservation)
            throw new VoiceError("INSUFFICIENT_CREDITS", 402);
        return tx.voiceStudioGeneration.create({ data: { id, userId, businessId: project.businessId, projectId: project.id, idempotencyKey: input.idempotencyKey, inputHash, text, graphemes: graphemes(text), providerCharacters: Array.from(text).length, segmentIndex: input.segmentIndex, language: project.language, voiceId: voice.id, modelId: model.id, voiceSettings: JSON.stringify(settings), pricingSnapshot: JSON.stringify({...policy, trialSample: !planOk}), estimatedSeconds: estimatedSeconds(text, project.language), reservedCredits: reserved, ...reservation } });
    });
}
/** Exactly one final transition owns settlement; all ledger rows are append-only. */
export async function finishGeneration(id: string, status: "READY" | "FAILED" | "CANCELLED", details: {
    durationMs?: number;
    storageKey?: string;
    bytes?: number;
    waveform?: number[];
    errorCode?: string;
    adminActor?: string;
    note?: string;
} = {}) {
    let settled = false;
    const result = await prisma.$transaction(async (tx) => {
        const row = await tx.voiceStudioGeneration.findUniqueOrThrow({ where: { id } });
        if (!["RUNNING", "QUEUED", "REVIEW"].includes(row.status))
            return row;
        settled = true;
        const policy = JSON.parse(row.pricingSnapshot) as VoicePolicy;
        if (status === "READY" && (!details.storageKey || !details.durationMs || details.durationMs > policy.maxDurationSeconds * 1000))
            throw new VoiceError("INVALID_FINAL_AUDIO");
        const snapshot = JSON.parse(row.pricingSnapshot) as VoicePolicy & {trialSample?: boolean};
        const charged = status === "READY" && !(snapshot.trialSample && snapshot.trialFree) ? creditsFor(details.durationMs! / 1000, policy, row.modelId) : 0;
        if (charged > row.reservedCredits)
            throw new VoiceError("RESERVATION_EXCEEDED");
        const changed = await tx.voiceStudioGeneration.updateMany({ where: { id, status: row.status }, data: { status, chargedCredits: charged, refundedCredits: row.reservedCredits - charged, durationMs: details.durationMs, storageKey: details.storageKey, bytes: details.bytes, waveform: details.waveform ? JSON.stringify(details.waveform) : undefined, errorCode: details.errorCode, completedAt: new Date(), expiresAt: status === "READY" ? new Date(Date.now() + policy.retentionDays * 86400000) : null } });
        if (!changed.count)
            throw new VoiceError("JOB_CHANGED");
        await releaseLoggedCredits(tx, row, row.reservedCredits - charged, `voice:${id}:refund`, { generationId: id, status });
        await tx.usageLog.create({ data: { userId: row.userId, type: "voice_studio_settlement", credits: 0, requestId: `voice:${id}:settle`, provider: "elevenlabs", model: row.modelId, mediaSeconds: details.durationMs ? details.durationMs / 1000 : null, estimatedCostUsd: row.providerCostUsd, metadata: JSON.stringify({ generationId: id, charged, pricingVersion: policy.version, status }) } });
        if (details.adminActor)
            await tx.auditLog.create({ data: { actorId: details.adminActor, action: "voice_studio.reconciled", targetId: id, metadata: JSON.stringify({ status, note: details.note }) } });
        return tx.voiceStudioGeneration.findUniqueOrThrow({ where: { id } });
    // SQLite is shared by every process; under load the 5s default expired mid-settlement (P2028) and good audio went to REVIEW.
    }, { maxWait: 15000, timeout: 20000 });
    if (settled && status !== "CANCELLED")
        await recordVoiceOutcome(result.userId, id, status);
    return result;
}
/** Growth events from the authoritative final state (after commit), never from the Generate click. */
async function recordVoiceOutcome(userId: string, id: string, status: "READY" | "FAILED") {
    if (status === "FAILED") {
        await trackEvent({ name: "ai_generation_failed", userId, moduleId: "voice-studio", idempotencyKey: `voice:${id}:failed` });
        return;
    }
    await trackEvent({ name: "ai_generation_succeeded", userId, moduleId: "voice-studio", idempotencyKey: `voice:${id}:ready` });
    const ready = await prisma.voiceStudioGeneration.count({ where: { userId, status: { in: ["READY", "DELETED"] }, storageKey: { not: null } } });
    if (ready === 1) {
        await trackEvent({ name: "first_voice_generated", userId, moduleId: "voice-studio", idempotencyKey: `voice:first:${userId}` });
        await trackEvent({ name: "first_value_achieved", userId, moduleId: "voice-studio", idempotencyKey: `fv:voice-studio:${userId}` });
    } else if (ready === 2)
        await trackEvent({ name: "second_voice_generated", userId, moduleId: "voice-studio", idempotencyKey: `voice:second:${userId}` });
}
export async function cancelGeneration(userId: string, id: string) { const row = await ownedGeneration(userId, id); if (row.status === "CANCELLED")
    return row; if (row.status !== "QUEUED")
    throw new VoiceError("CANNOT_CANCEL_DISPATCHED_JOB"); return prisma.$transaction(async (tx) => { const changed = await tx.voiceStudioGeneration.updateMany({ where: { id, status: "QUEUED" }, data: { status: "CANCELLED", refundedCredits: row.reservedCredits, completedAt: new Date() } }); if (changed.count)
    await releaseLoggedCredits(tx, row, row.reservedCredits, `voice:${id}:refund`, { generationId: id, status: "CANCELLED" }); return tx.voiceStudioGeneration.findUniqueOrThrow({ where: { id } }); }); }
export async function audioUrl(userId: string, id: string, download = false) { const row = await ownedGeneration(userId, id); if (row.status !== "READY" || !row.storageKey || !row.expiresAt || row.expiresAt <= new Date())
    throw new VoiceError("AUDIO_EXPIRED_OR_UNAVAILABLE", 410); return signedPrivateObject(row.storageKey, download ? `aifekr-${row.id}.mp3` : undefined); }
/** Audio kept on the server's disk (R2 fallback) is streamed by the route itself, with the same owner and expiry checks. */
export async function localAudio(userId: string, id: string) { const row = await ownedGeneration(userId, id); if (row.status !== "READY" || !isLocalKey(row.storageKey) || !row.expiresAt || row.expiresAt <= new Date())
    return null; return readLocalAudio(row.storageKey); }
export function publicGeneration(row: VoiceStudioGeneration) { const output = { ...row, errorCode: publicJobCode(row.status, row.errorCode) }; for (const key of ["storageKey", "pricingSnapshot", "usageLogId", "payerTeamId", "mirroredAi", "inputHash"] as const)
    Reflect.deleteProperty(output, key); return output; }
