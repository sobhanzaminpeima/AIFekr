import { prisma } from "@/lib/db/prisma";
import { deletePrivateObject, uploadPrivateObject, privateStorageConfigured } from "@/lib/storage/r2";
import { voicePolicy } from "./config";
import { finishGeneration } from "./service";
import { SpeechFailure, synthesize, voiceSettingsSchema, assertSpeechQuota, keepCatalogFresh, refreshSpeechCatalog } from "./provider";
import { inspectAudio } from "./audio";
import { VoiceError, type VoicePolicy } from "./domain";
import { notify } from "@/lib/notifications/create";
import { recordGenerationFailed, recordGenerationSucceeded } from "@/lib/growth/generation";
import { isProviderFault, providerHealth, recordProviderFailure, recordProviderSuccess, reopenAfterProbe, shouldProbe } from "@/lib/monitoring/providerHealth";
import { isLocalKey, LOCAL_PREFIX, readLocalAudio, removeLocalAudio, saveLocalAudio } from "./localAudio";
/** Counts a failed job against ElevenLabs only when the service, not the text or our own storage, was the cause. */
async function noteProviderFailure(error: unknown) {
    if (!(error instanceof VoiceError) || !/^(ELEVENLABS_|PROVIDER_|QUOTA_UNAVAILABLE)/.test(error.code)) return;
    const httpStatus = error instanceof SpeechFailure ? error.httpStatus : null;
    if (!isProviderFault(httpStatus)) return;
    await recordProviderFailure("elevenlabs", "ساخت صدا (ElevenLabs)", { code: error.code, httpStatus, detail: error instanceof SpeechFailure ? error.detail : null });
}
/**
 * Voice creation closed because of the ElevenLabs account (key, permission, quota)?
 * Each tick asks again with free read-only calls and reopens it once they pass, so nobody has to press "test connection".
 */
export async function reopenWhenFixed(): Promise<boolean> {
    try {
        if (!shouldProbe(await providerHealth("elevenlabs"))) return false;
        const { quota } = await refreshSpeechCatalog();
        if (typeof quota.limit === "number" && typeof quota.used === "number" && quota.limit - quota.used <= 0) return false;
        await reopenAfterProbe("elevenlabs");
        return true;
    }
    catch { return false; }
}
/** Transient database/network failures worth retrying: SQLite busy/timeouts, expired transactions, dropped sockets. */
export function isTransient(error: unknown): boolean {
    const e = error as { code?: string; name?: string; message?: string } | null;
    if (!e) return false;
    if (e.code && ["P1008", "P2028", "P2034", "P1017", "ECONNRESET", "ETIMEDOUT", "EAI_AGAIN", "EPIPE"].includes(e.code)) return true;
    return /ECONNRESET|socket hang up|ETIMEDOUT|database is locked|timed out|Transaction already closed/i.test(`${e.name ?? ""} ${e.message ?? ""}`);
}
/** Runs a step up to `attempts` times, waiting longer each time, retrying only transient failures. */
export async function withRetry<T>(fn: () => Promise<T>, attempts = 3, baseMs = 1500, sleep = (ms: number) => new Promise(r => setTimeout(r, ms))): Promise<T> {
    for (let i = 1; ; i++) {
        try { return await fn(); }
        catch (error) { if (i >= attempts || !isTransient(error)) throw error; await sleep(baseMs * i); }
    }
}
export async function processVoiceTick() {
    const policy = await voicePolicy();
    if (policy.enabled) { await keepCatalogFresh(); await reopenWhenFixed(); }
    await prisma.voiceStudioGeneration.updateMany({ where: { status: "RUNNING", startedAt: { lt: new Date(Date.now() - 300000) } }, data: { status: "REVIEW", errorCode: "WORKER_INTERRUPTED_REVIEW_REQUIRED" } });
    // Object deletion is retryable and unbilled. Revoke access before removing bytes.
    const expired = await prisma.voiceStudioGeneration.findMany({ where: { status: "READY", expiresAt: { lte: new Date() } }, take: 10 });
    for (const row of expired)
        await prisma.voiceStudioGeneration.updateMany({ where: { id: row.id, status: "READY" }, data: { status: "DELETED", deletedAt: new Date(), text: "" } });
    if (privateStorageConfigured())
        for (const row of await prisma.voiceStudioGeneration.findMany({ where: { deletedAt: { not: null }, storageKey: { not: null } }, take: 10 })) {
            try {
                if (isLocalKey(row.storageKey)) await removeLocalAudio(row.storageKey);
                else await deletePrivateObject(row.storageKey!);
                await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { storageKey: null } });
            }
            catch { /* Retry on the next maintenance tick. */ }
        }
    // Move audio kept on local disk (R2 was unreachable when it was made) to R2 now; access never breaks meanwhile.
    if (privateStorageConfigured())
        for (const row of await prisma.voiceStudioGeneration.findMany({ where: { status: "READY", storageKey: { startsWith: LOCAL_PREFIX } }, take: 5 })) {
            try {
                const key = row.storageKey!.slice(LOCAL_PREFIX.length);
                await uploadPrivateObject(await readLocalAudio(row.storageKey!), key, "audio/mpeg", 20000);
                const moved = await prisma.voiceStudioGeneration.updateMany({ where: { id: row.id, storageKey: row.storageKey }, data: { storageKey: key } });
                if (moved.count) await removeLocalAudio(row.storageKey!);
            }
            catch { /* Retry on the next maintenance tick. */ }
        }
    const row = await prisma.$transaction(async (tx) => { if (await tx.voiceStudioGeneration.count({ where: { status: "RUNNING" } }) >= policy.maxConcurrent)
        return null; const next = await tx.voiceStudioGeneration.findFirst({ where: { status: "QUEUED" }, orderBy: { createdAt: "asc" } }); if (!next)
        return null; const claim = await tx.voiceStudioGeneration.updateMany({ where: { id: next.id, status: "QUEUED" }, data: { status: "RUNNING", startedAt: new Date(), attempts: { increment: 1 } } }); return claim.count ? next : null; });
    if (!row)
        return { processed: 0 };
    if (!policy.enabled || !policy.allowedModels.includes(row.modelId) || policy.allowedVoices.length && !policy.allowedVoices.includes(row.voiceId)) {
        await finishGeneration(row.id, "FAILED", { errorCode: "MODULE_PAUSED_REFUNDED" });
        return { processed: 1 };
    }
    let dispatched = false;
    try {
        await assertSpeechQuota(row.providerCharacters);
        await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { providerStartedAt: new Date() } });
        dispatched = true;
        const bytes = await synthesize({ text: row.text, voiceId: row.voiceId, modelId: row.modelId, language: row.language, settings: voiceSettingsSchema.parse(JSON.parse(row.voiceSettings)) }, async (requestId, billedCharacters) => { const snapshot = JSON.parse(row.pricingSnapshot) as VoicePolicy; const unit = snapshot.modelUsdPer1k[row.modelId]; await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { providerRequestId: requestId, billedCharacters, providerCostUsd: unit !== undefined ? (billedCharacters ?? row.providerCharacters) * unit / 1000 : null } }); });
        await recordProviderSuccess("elevenlabs", "ساخت صدا (ElevenLabs)");
        const audio = await inspectAudio(bytes), snapshot = JSON.parse(row.pricingSnapshot) as VoicePolicy;
        if (audio.durationMs > snapshot.maxDurationSeconds * 1000) {
            await finishGeneration(row.id, "FAILED", { durationMs: audio.durationMs, errorCode: "OUTPUT_OVER_LIMIT_FULL_REFUND" });
            return { processed: 1 };
        }
        let storageKey = `voice-studio/${row.userId}/${row.id}.mp3`;
        // Record the deterministic object key before upload so interrupted settlements remain recoverable.
        await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { storageKey, durationMs: audio.durationMs, bytes: bytes.length, waveform: JSON.stringify(audio.waveform) } });
        try {
            // Two short tries (a 100 KB clip uploads in well under a second when R2 is reachable), then the disk fallback: the user never waits minutes.
            await withRetry(() => uploadPrivateObject(bytes, storageKey, "audio/mpeg", 10000), 2, 1000);
        }
        catch (uploadError) {
            // The audio exists and was billed by the provider: keep it on disk instead of failing the user.
            console.warn("voice_worker_r2_upload_fallback_local", row.id, String((uploadError as Error)?.message ?? uploadError).slice(0, 200));
            storageKey = await saveLocalAudio(storageKey, bytes);
            await prisma.voiceStudioGeneration.update({ where: { id: row.id }, data: { storageKey } });
        }
        const settled = await withRetry(() => finishGeneration(row.id, "READY", { ...audio, storageKey, bytes: bytes.length }));
        if (settled.status !== "READY")
            await (isLocalKey(storageKey) ? removeLocalAudio(storageKey) : deletePrivateObject(storageKey));
        else {
            await recordGenerationSucceeded(row.userId, "voice", row.id);
            await notify(row.userId, { type: "voice_studio_ready", title: row.language === "fa" ? "فایل صوتی شما آماده است" : "Your audio is ready", link: `/voice-studio?project=${row.projectId}` });
        }
    }
    catch (error) {
        const e = error as { name?: string; code?: string; message?: string };
        console.error("voice_worker_generation_failed", row.id, e?.name, e?.code, String(e?.message ?? error).slice(0, 300));
        await noteProviderFailure(error);
        if (!dispatched || error instanceof SpeechFailure && error.confirmedNoOutput) {
            await finishGeneration(row.id, "FAILED", { errorCode: error instanceof VoiceError ? error.code : "PRECHECK_FAILED_REFUNDED" });
            await recordGenerationFailed(row.userId, "voice", "provider", row.id);
        }
        else
            await prisma.voiceStudioGeneration.updateMany({ where: { id: row.id, status: "RUNNING" }, data: { status: "REVIEW", errorCode: error instanceof SpeechFailure ? error.code : "OUTCOME_REQUIRES_RECONCILIATION" } });
    }
    return { processed: 1 };
}
