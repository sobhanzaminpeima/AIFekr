import { beforeEach, afterAll, describe, it, expect, vi } from "vitest";
const mocks = vi.hoisted(() => ({ business: null as string | null, storage: true, mode: "success", duration: 12000, calls: 0 }));
vi.mock("@/lib/organization/context", () => ({ resolveOrganizationContext: vi.fn(async () => mocks.business ? { businessId: mocks.business } : null) }));
vi.mock("@/lib/storage/r2", () => ({ privateStorageConfigured: () => mocks.storage, signedPrivateObject: vi.fn(async () => "https://private.example/signed"), uploadPrivateObject: vi.fn(async () => { if (mocks.mode === "storage")
        throw Error("storage unavailable"); }), deletePrivateObject: vi.fn() }));
vi.mock("./provider", async (importOriginal) => { const actual = await importOriginal<typeof import("./provider")>(); return { ...actual, assertSpeechQuota: vi.fn(async () => { if (mocks.mode === "quota")
        throw Error("quota"); }), synthesize: vi.fn(async (_input, headers) => { mocks.calls++; if (mocks.mode === "unknown")
        throw new actual.SpeechFailure("PROVIDER_OUTCOME_UNKNOWN", false); if (mocks.mode === "rejected")
        throw new actual.SpeechFailure("ELEVENLABS_HTTP_403", true); await headers("test-request", 15); return Buffer.alloc(256); }) }; });
vi.mock("./audio", () => ({ inspectAudio: vi.fn(async () => ({ durationMs: mocks.duration, waveform: [.2, .7] })) }));
vi.mock("@/lib/notifications/create", () => ({ notify: vi.fn() }));
import { prisma } from "@/lib/db/prisma";
import { defaults } from "./domain";
import { bootstrap, enqueueSpeech, finishGeneration, cancelGeneration, ownedProject, ownedGeneration, saveProject, audioUrl, savePreset, presetsFor } from "./service";
import { processVoiceTick } from "./worker";
const input = (projectId: string, key = crypto.randomUUID()) => ({ projectId, segmentIndex: 0, voiceId: "testvoice", modelId: "test-model", idempotencyKey: key, settings: {} });
beforeEach(async () => {
    mocks.business = null;
    mocks.storage = true;
    await prisma.voiceStudioGeneration.deleteMany();
    await prisma.voiceStudioProject.deleteMany();
    await prisma.usageLog.deleteMany({ where: { userId: { in: ["voice-alice", "voice-bob"] } } });
    await prisma.siteSetting.deleteMany({ where: { key: { startsWith: "voiceStudio" } } });
    // A provider outage simulated by one test must not pause the next one.
    await prisma.siteSetting.deleteMany({ where: { key: "providerHealth:elevenlabs" } });
    await prisma.moduleRegistry.deleteMany({ where: { key: "voice-studio" } });
    for (const id of ["voice-alice", "voice-bob"])
        await prisma.user.upsert({ where: { id }, create: { id, credits: 500, aiCredits: 500, plan: "PRO", planExpiry: new Date(Date.now() + 86400000) }, update: { credits: 500, aiCredits: 500, plan: "PRO", planExpiry: new Date(Date.now() + 86400000) } });
    await prisma.siteSetting.createMany({ data: [{ key: "voiceStudioSettings", value: JSON.stringify({ ...defaults, enabled: true, allowedModels: ["test-model"] }) }, { key: "voiceStudioCatalog", value: JSON.stringify({ fetchedAt: new Date().toISOString(), models: [{ id: "test-model", name: "Test", languages: [{ id: "fa", name: "Persian" }], maxCharacters: 5000, style: false, speakerBoost: false }], voices: [{ id: "testvoice", name: "Test voice", labels: {}, preview: null }] }) }] });
});
afterAll(() => prisma.$disconnect());
async function project() { return saveProject("voice-alice", { name: "Test", text: "سلام دوست من.", language: "fa" }); }
describe("Voice Studio reservations and access", () => {
    it("allows exactly two free samples without spending the user's credits", async () => {
        await prisma.user.update({where:{id:"voice-alice"},data:{plan:"FREE",planExpiry:null,credits:0,aiCredits:0}});
        const policy = {...defaults,enabled:true,allowedModels:["test-model"],trialGenerations:2,trialFree:true};
        await prisma.siteSetting.update({where:{key:"voiceStudioSettings"},data:{value:JSON.stringify(policy)}});
        const p=await project();
        for(let i=0;i<2;i++) {
            const request=input(p.id),job=await enqueueSpeech("voice-alice",request);
            expect(job.reservedCredits).toBe(0);
            const ready=await finishGeneration(job.id,"READY",{durationMs:12000,storageKey:`trial/${i}.mp3`});
            expect(ready.chargedCredits).toBe(0);
            expect((await enqueueSpeech("voice-alice",request)).id).toBe(job.id);
        }
        await expect(enqueueSpeech("voice-alice",input(p.id))).rejects.toThrow("PLAN_REQUIRED");
        expect((await prisma.user.findUniqueOrThrow({where:{id:"voice-alice"}})).credits).toBe(0);
    });
    it("restores the free allowance after a confirmed failed generation", async () => {
        await prisma.user.update({where:{id:"voice-alice"},data:{plan:"FREE",planExpiry:null,credits:0,aiCredits:0}});
        await prisma.siteSetting.update({where:{key:"voiceStudioSettings"},data:{value:JSON.stringify({...defaults,enabled:true,allowedModels:["test-model"],trialGenerations:2,trialFree:true})}});
        const p=await project(),job=await enqueueSpeech("voice-alice",input(p.id));
        await finishGeneration(job.id,"FAILED");
        expect((await enqueueSpeech("voice-alice",input(p.id))).reservedCredits).toBe(0);
    });
    it("keeps the audio on the server when R2 upload keeps failing, delivered once without a paid retry", async () => { const dir = await (await import("node:fs/promises")).mkdtemp((await import("node:path")).join((await import("node:os")).tmpdir(), "vs-")); process.env.VOICE_LOCAL_AUDIO_DIR = dir; try { mocks.mode = "storage"; mocks.calls = 0; mocks.duration = 12000; const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick(); const row = await prisma.voiceStudioGeneration.findUniqueOrThrow({ where: { id: job.id } }); expect(row.status).toBe("READY"); expect(row.storageKey?.startsWith("local:")).toBe(true); await processVoiceTick(); expect(mocks.calls).toBe(1); } finally { mocks.mode = "success"; delete process.env.VOICE_LOCAL_AUDIO_DIR; } });
    it.each(["unknown"])("holds ambiguous %s outcomes without a paid retry", async (mode) => { mocks.mode = mode; mocks.calls = 0; mocks.duration = 12000; const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick(); expect((await prisma.voiceStudioGeneration.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("REVIEW"); await processVoiceTick(); expect(mocks.calls).toBe(1); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(410); mocks.mode = "success"; });
    it.each(["quota", "rejected"])("refunds confirmed %s failures", async (mode) => { mocks.mode = mode; mocks.calls = 0; const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick(); expect((await prisma.voiceStudioGeneration.findUniqueOrThrow({ where: { id: job.id } })).status).toBe("FAILED"); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(500); mocks.mode = "success"; });
    it("refuses new requests without reserving credits while the provider is down", async () => {
        mocks.mode = "rejected";
        const p = await project(); await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick();
        await expect(enqueueSpeech("voice-alice", input(p.id))).rejects.toThrow("VOICE_TEMPORARILY_UNAVAILABLE");
        expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(500);
        expect((await bootstrap("voice-alice")).outage).toBe(true);
    });
    it("delivers a validated durable output and settles once", async () => { mocks.mode = "success"; mocks.duration = 12000; mocks.calls = 0; const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick(); const row = await prisma.voiceStudioGeneration.findUniqueOrThrow({ where: { id: job.id } }); expect(row.status).toBe("READY"); expect(row.providerRequestId).toBe("test-request"); expect(row.chargedCredits).toBe(45); await processVoiceTick(); expect(mocks.calls).toBe(1); });
    it("rejects an actual output over 60 seconds and refunds in full", async () => { mocks.mode = "success"; mocks.duration = 60001; const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await processVoiceTick(); expect((await prisma.voiceStudioGeneration.findUniqueOrThrow({ where: { id: job.id } })).errorCode).toBe("OUTPUT_OVER_LIMIT_FULL_REFUND"); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(500); mocks.duration = 12000; });
    it("reserves once, settles actual duration, releases unused funds and keeps ledger immutable", async () => { const p = await project(), req = input(p.id); const job = await enqueueSpeech("voice-alice", req); const original = await prisma.usageLog.findUniqueOrThrow({ where: { id: job.usageLogId } }); expect(job.reservedCredits).toBe(90); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(410); expect((await enqueueSpeech("voice-alice", req)).id).toBe(job.id); const settled = await finishGeneration(job.id, "READY", { durationMs: 12000, storageKey: "voice-studio/test.mp3", bytes: 100, waveform: [.2] }); expect(settled.chargedCredits).toBe(45); expect(settled.refundedCredits).toBe(45); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(455); await finishGeneration(job.id, "FAILED"); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(455); expect((await prisma.usageLog.findUniqueOrThrow({ where: { id: job.usageLogId } })).metadata).toBe(original.metadata); const logs = await prisma.usageLog.findMany({ where: { userId: "voice-alice" } }); expect(logs.reduce((sum, r) => sum + r.credits, 0)).toBe(45); });
    it("does not overspend concurrent requests", async () => { const p = await project(); await prisma.user.update({ where: { id: "voice-alice" }, data: { credits: 90, aiCredits: 90 } }); const outcomes = await Promise.allSettled([enqueueSpeech("voice-alice", input(p.id)), enqueueSpeech("voice-alice", input(p.id))]); expect(outcomes.filter(x => x.status === "fulfilled")).toHaveLength(1); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(0); expect(await prisma.voiceStudioGeneration.count()).toBe(1); });
    it("prevents cross-user and cross-business reads", async () => { const p = await project(); await expect(ownedProject("voice-bob", p.id)).rejects.toThrow("PROJECT_NOT_FOUND"); const job = await enqueueSpeech("voice-alice", input(p.id)); await expect(ownedGeneration("voice-bob", job.id)).rejects.toThrow("AUDIO_NOT_FOUND"); mocks.business = "another-tenant"; await expect(ownedProject("voice-alice", p.id)).rejects.toThrow("PROJECT_NOT_FOUND"); });
    it("cancels queued work with an idempotent refund", async () => { const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await cancelGeneration("voice-alice", job.id); await cancelGeneration("voice-alice", job.id); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(500); });
    it("does not allow cancellation after provider dispatch", async () => { const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await prisma.voiceStudioGeneration.update({ where: { id: job.id }, data: { status: "RUNNING" } }); await expect(cancelGeneration("voice-alice", job.id)).rejects.toThrow("CANNOT_CANCEL_DISPATCHED_JOB"); });
    it("refunds confirmed failures and forbids delivering an overlong file", async () => { const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await expect(finishGeneration(job.id, "READY", { durationMs: 60001, storageKey: "test" })).rejects.toThrow("INVALID_FINAL_AUDIO"); await finishGeneration(job.id, "FAILED", { errorCode: "OUTPUT_OVER_LIMIT_FULL_REFUND" }); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(500); });
    it("fails closed on storage and unsupported language/settings", async () => { const p = await project(); mocks.storage = false; await expect(enqueueSpeech("voice-alice", input(p.id))).rejects.toThrow("PRIVATE_STORAGE_REQUIRED"); mocks.storage = true; await expect(enqueueSpeech("voice-alice", { ...input(p.id), settings: { style: .5 } })).rejects.toThrow("UNSUPPORTED_VOICE_SETTINGS"); await prisma.voiceStudioProject.update({ where: { id: p.id }, data: { language: "zz" } }); await expect(enqueueSpeech("voice-alice", input(p.id))).rejects.toThrow("LANGUAGE_NOT_SUPPORTED"); });
    it("rejects expired or unfinished downloads without charging", async () => { const p = await project(), job = await enqueueSpeech("voice-alice", input(p.id)); await expect(audioUrl("voice-alice", job.id)).rejects.toThrow("AUDIO_EXPIRED_OR_UNAVAILABLE"); await finishGeneration(job.id, "READY", { durationMs: 1000, storageKey: "private.mp3" }); await expect(audioUrl("voice-alice", job.id)).resolves.toContain("signed"); expect((await prisma.user.findUniqueOrThrow({ where: { id: "voice-alice" } })).credits).toBe(455); });
    it("isolates persistent presets", async () => { await savePreset("voice-alice", { name: "Narration", voiceId: "testvoice", modelId: "test-model", settings: { stability: .5 } }); expect(await presetsFor("voice-alice")).toHaveLength(1); expect(await presetsFor("voice-bob")).toHaveLength(0); });
});
