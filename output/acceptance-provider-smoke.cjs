"use strict";
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key2 of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key2) && key2 !== except)
        __defProp(to, key2, { get: () => from[key2], enumerable: !(desc = __getOwnPropDesc(from, key2)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/lib/db/prisma.ts
var import_client, globalForPrisma, prisma;
var init_prisma = __esm({
  "src/lib/db/prisma.ts"() {
    "use strict";
    import_client = require("@prisma/client");
    globalForPrisma = globalThis;
    prisma = globalForPrisma.prisma ?? new import_client.PrismaClient({
      log: process.env.NODE_ENV === "development" ? ["error", "warn"] : ["error"]
    });
    if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
  }
});

// src/lib/crypto/secretBox.ts
function key() {
  const raw = process.env.TOKEN_ENCRYPTION_KEY || process.env.JWT_SECRET;
  if (!raw) throw new Error("TOKEN_ENCRYPTION_KEY (or JWT_SECRET) is required to encrypt stored credentials");
  return (0, import_crypto.createHash)("sha256").update("secretbox:" + raw).digest();
}
function isEncrypted(value) {
  return value.startsWith(PREFIX);
}
function decryptSecret(stored) {
  if (!isEncrypted(stored)) return stored;
  const [iv, tag, data] = stored.slice(PREFIX.length).split(":");
  if (!iv || !tag || !data) throw new Error("malformed encrypted value");
  const decipher = (0, import_crypto.createDecipheriv)("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
var import_crypto, PREFIX;
var init_secretBox = __esm({
  "src/lib/crypto/secretBox.ts"() {
    "use strict";
    import_crypto = require("crypto");
    PREFIX = "enc:v1:";
  }
});

// src/lib/cloudflare/config.ts
async function getCloudflareConfig() {
  const row = await prisma.siteSetting.findUnique({ where: { key: CLOUDFLARE_SETTING } });
  return schema.parse(row ? JSON.parse(row.value) : {});
}
var import_zod3, CLOUDFLARE_SETTING, schema;
var init_config = __esm({
  "src/lib/cloudflare/config.ts"() {
    "use strict";
    import_zod3 = require("zod");
    init_prisma();
    init_secretBox();
    CLOUDFLARE_SETTING = "cloudflarePlatformConfig";
    schema = import_zod3.z.object({ enabled: import_zod3.z.boolean().default(false), accountId: import_zod3.z.string().regex(/^[a-f0-9]{32}$/i).or(import_zod3.z.literal("")).default(""), token: import_zod3.z.string().max(4096).default(""), lastCheckedAt: import_zod3.z.string().datetime().nullable().default(null), status: import_zod3.z.enum(["UNCONFIGURED", "ACTIVE", "ACTIVE_LIMITED", "ERROR"]).default("UNCONFIGURED"), accountName: import_zod3.z.string().max(300).default(""), lastError: import_zod3.z.string().max(500).default("") }).strict();
  }
});

// src/lib/video-factory/errors.ts
var FactoryError;
var init_errors = __esm({
  "src/lib/video-factory/errors.ts"() {
    "use strict";
    FactoryError = class extends Error {
      constructor(code, status = 409) {
        super(code);
        this.code = code;
        this.status = status;
      }
    };
  }
});

// src/lib/video-factory/rate-card.json
var rate_card_default;
var init_rate_card = __esm({
  "src/lib/video-factory/rate-card.json"() {
    rate_card_default = {
      checkedAt: "2026-10-19",
      billingRoute: "DIRECT",
      minimumMarginPercent: 50,
      paymentFeePercent: 4,
      paymentFixedUsd: 0.3,
      retryReservePercent: 25,
      platformUsdPerMinute: 0.2,
      remotionUsdPerMinute: 0.1,
      infrastructureMeasured: false,
      rates: [
        { id: "writer-input", model: "claude-opus-5-5", unit: "million tokens", usd: 4, quantityPerMinute: 0.02, source: "https://www.anthropic.com/claude/opus" },
        { id: "writer-output", model: "claude-opus-5-5", unit: "million tokens", usd: 20, quantityPerMinute: 6e-3, source: "https://www.anthropic.com/claude/opus" },
        { id: "research-input", model: "gemini-3.1-pro-preview", unit: "million tokens", usd: 2, quantityPerMinute: 0.016, source: "https://ai.google.dev/gemini-api/docs/pricing" },
        { id: "research-output", model: "gemini-3.1-pro-preview", unit: "million tokens", usd: 12, quantityPerMinute: 4e-3, source: "https://ai.google.dev/gemini-api/docs/pricing" },
        { id: "images", model: "gemini-3.1-flash-image", unit: "1K image", usd: 0.067, quantityPerMinute: 8, source: "https://ai.google.dev/gemini-api/docs/pricing" },
        { id: "image-input", model: "gemini-3.1-flash-image", unit: "million tokens", usd: 0.5, quantityPerMinute: 4e-3, source: "https://ai.google.dev/gemini-api/docs/pricing" },
        { id: "image-text-output", model: "gemini-3.1-flash-image", unit: "million tokens", usd: 3, quantityPerMinute: 8e-4, source: "https://ai.google.dev/gemini-api/docs/pricing" },
        { id: "voice", model: "eleven_v3", unit: "1000 characters", usd: 0.08, quantityPerMinute: 1, source: "https://elevenlabs.io/pricing/api" },
        { id: "music", model: "music_v1", unit: "minute", usd: 0.15, quantityPerMinute: 1, source: "https://elevenlabs.io/pricing/api" }
      ]
    };
  }
});

// src/lib/video-factory/costing.ts
var import_zod4, rateCardSchema, defaultRateCard;
var init_costing = __esm({
  "src/lib/video-factory/costing.ts"() {
    "use strict";
    import_zod4 = require("zod");
    init_rate_card();
    rateCardSchema = import_zod4.z.object({
      checkedAt: import_zod4.z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      billingRoute: import_zod4.z.enum(["DIRECT", "RESELLER"]),
      minimumMarginPercent: import_zod4.z.number().min(50).max(95),
      paymentFeePercent: import_zod4.z.number().min(0).max(20),
      paymentFixedUsd: import_zod4.z.number().min(0).max(100),
      retryReservePercent: import_zod4.z.number().min(0).max(200),
      platformUsdPerMinute: import_zod4.z.number().min(0).max(100),
      remotionUsdPerMinute: import_zod4.z.number().min(0).max(100),
      infrastructureMeasured: import_zod4.z.boolean(),
      rates: import_zod4.z.array(import_zod4.z.object({ id: import_zod4.z.string().min(1).max(80), model: import_zod4.z.string().min(1).max(100), unit: import_zod4.z.string().min(1).max(80), usd: import_zod4.z.number().finite().min(0).max(1e3), quantityPerMinute: import_zod4.z.number().finite().min(0).max(1e6), source: import_zod4.z.string().url().max(500) }).strict()).min(1).max(30)
    }).strict().superRefine((v, c) => {
      if (new Set(v.rates.map((r) => r.id)).size !== v.rates.length) c.addIssue({ code: "custom", message: "Duplicate rate IDs" });
      if (v.minimumMarginPercent + v.paymentFeePercent >= 100) c.addIssue({ code: "custom", message: "Margin and payment fees must total less than 100%" });
    });
    defaultRateCard = rateCardSchema.parse(rate_card_default);
  }
});

// src/lib/video-factory/economics.ts
var import_zod5, commercialSchema, detailedCommercialSchema;
var init_economics = __esm({
  "src/lib/video-factory/economics.ts"() {
    "use strict";
    import_zod5 = require("zod");
    init_errors();
    init_costing();
    commercialSchema = import_zod5.z.object({ mode: import_zod5.z.enum(["ACTION", "DURATION_RETAIL"]).default("ACTION"), status: import_zod5.z.enum(["DRAFT", "APPROVED"]).default("DRAFT"), estimated: import_zod5.z.boolean().default(true), baseSeconds: import_zod5.z.number().int().min(15).max(3600).default(600), estimatedCostCents: import_zod5.z.number().int().min(0).max(1e7).default(2500), saleCents: import_zod5.z.number().int().positive().max(1e7).default(5900), overheadCents: import_zod5.z.number().int().nonnegative().max(1e7).default(0), referencePlanCode: import_zod5.z.string().regex(/^[A-Z0-9_]{2,60}$/).default("PRO_USD"), creditRate: import_zod5.z.object({ planCode: import_zod5.z.string(), usdCents: import_zod5.z.number().int().positive(), credits: import_zod5.z.number().int().positive() }).nullable().default(null), textModels: import_zod5.z.object({ writer: import_zod5.z.string().max(100).default("claude"), researcher: import_zod5.z.string().max(100).default("gemini") }).default({ writer: "claude", researcher: "gemini" }), renderer: import_zod5.z.enum(["FFMPEG", "REMOTION"]).default("FFMPEG"), remotionLicenseApproved: import_zod5.z.boolean().default(false) }).strict();
    detailedCommercialSchema = commercialSchema.extend({ rateCard: rateCardSchema.nullable().default(null), motionModel: import_zod5.z.string().max(100).default(""), pipeline: import_zod5.z.enum(["LEGACY", "IMAGE_MOTION"]).default("LEGACY") });
  }
});

// src/lib/video-factory/domain.ts
var import_zod6, configurationSchema, projectSchema, shotSchema, chapterSchema, manifestSchema, policySchema;
var init_domain = __esm({
  "src/lib/video-factory/domain.ts"() {
    "use strict";
    import_zod6 = require("zod");
    init_economics();
    init_errors();
    init_errors();
    configurationSchema = import_zod6.z.object({
      durationSeconds: import_zod6.z.number().int().min(15).max(3600),
      language: import_zod6.z.enum(["fa", "en", "de", "tr"]),
      ratio: import_zod6.z.enum(["16:9", "9:16", "1:1"]),
      mode: import_zod6.z.enum(["AUTOPILOT", "REVIEW_GATES", "PRO_STUDIO"]),
      quality: import_zod6.z.enum(["SMART", "CINEMATIC_HYBRID", "FILM_STUDIO"]),
      budgetCap: import_zod6.z.number().int().min(1).max(1e6),
      audience: import_zod6.z.string().max(500).default(""),
      genre: import_zod6.z.string().max(100).default("educational"),
      styleBible: import_zod6.z.string().max(6e3).default(""),
      mediaMode: import_zod6.z.enum(["ANIMATIC", "MULTIMEDIA"]).default("ANIMATIC"),
      shotsPerChapter: import_zod6.z.number().int().min(1).max(30).default(8),
      narration: import_zod6.z.boolean().default(false),
      music: import_zod6.z.boolean().default(false),
      musicPrompt: import_zod6.z.string().max(2e3).default("Instrumental background, no vocals"),
      voice: import_zod6.z.enum(["alloy", "ash", "ballad", "coral", "echo", "fable", "onyx", "nova", "sage", "shimmer", "verse", "marin", "cedar"]).default("alloy"),
      resolution: import_zod6.z.enum(["720p", "1080p"]).default("720p"),
      captions: import_zod6.z.boolean().default(true),
      captionStyle: import_zod6.z.enum(["CLEAN", "BOXED", "LARGE"]).default("CLEAN"),
      transition: import_zod6.z.enum(["CUT", "FADE"]).default("FADE"),
      ideaLab: import_zod6.z.boolean().default(false),
      voiceProfileId: import_zod6.z.string().max(100).default(""),
      forcedAlignment: import_zod6.z.boolean().default(false),
      semanticReview: import_zod6.z.boolean().default(false),
      exportStems: import_zod6.z.boolean().default(false),
      transcriptionAssetId: import_zod6.z.string().max(100).default(""),
      pronunciation: import_zod6.z.array(import_zod6.z.object({ word: import_zod6.z.string().min(1).max(100), replacement: import_zod6.z.string().min(1).max(200) }).strict()).max(100).default([]),
      audioTracks: import_zod6.z.array(import_zod6.z.object({ assetId: import_zod6.z.string().max(100), startSeconds: import_zod6.z.number().min(0).max(3600), offsetSeconds: import_zod6.z.number().min(0).max(3600).default(0), durationSeconds: import_zod6.z.number().min(0.1).max(3600), gainDb: import_zod6.z.number().min(-60).max(6).default(-12), fadeSeconds: import_zod6.z.number().min(0).max(5).default(0.2), kind: import_zod6.z.enum(["SFX", "MUSIC", "VOICE"]) }).strict()).max(20).default([])
    }).strict();
    projectSchema = import_zod6.z.object({ title: import_zod6.z.string().trim().min(3).max(180), brief: import_zod6.z.string().trim().min(10).max(3e4), configuration: configurationSchema }).strict();
    shotSchema = import_zod6.z.object({
      id: import_zod6.z.string().regex(/^[a-zA-Z0-9_-]{1,64}$/),
      title: import_zod6.z.string().min(1).max(180),
      narration: import_zod6.z.string().max(3e3),
      visualPrompt: import_zod6.z.string().max(2e3),
      durationSeconds: import_zod6.z.number().finite().min(0.5).max(600).optional(),
      assetId: import_zod6.z.string().max(100).optional(),
      motion: import_zod6.z.enum(["STATIC", "PUSH_IN", "PAN", "TITLE", "CHART", "MAP"]).default("PUSH_IN"),
      animation: import_zod6.z.object({ fadeFrames: import_zod6.z.number().int().min(0).max(48), zoom: import_zod6.z.number().min(1).max(1.2), panPercent: import_zod6.z.number().min(-8).max(8) }).strict().optional(),
      chart: import_zod6.z.object({ labels: import_zod6.z.array(import_zod6.z.string().max(60)).min(1).max(10), values: import_zod6.z.array(import_zod6.z.number().finite().min(0).max(1e9)).min(1).max(10), unit: import_zod6.z.string().max(40).default("") }).strict().refine((v) => v.labels.length === v.values.length, "Chart labels and values must match").optional(),
      map: import_zod6.z.object({ locations: import_zod6.z.array(import_zod6.z.object({ label: import_zod6.z.string().max(60), latitude: import_zod6.z.number().finite().min(-90).max(90), longitude: import_zod6.z.number().finite().min(-180).max(180) }).strict()).min(1).max(10) }).strict().optional(),
      notes: import_zod6.z.string().max(2e3).default(""),
      revision: import_zod6.z.number().int().min(0).max(1e3).default(0),
      sfxPrompt: import_zod6.z.string().max(1e3).default("")
    }).strict();
    chapterSchema = import_zod6.z.object({ title: import_zod6.z.string().min(1).max(180), continuity: import_zod6.z.string().max(3e3), shots: import_zod6.z.array(shotSchema).min(1).max(30) }).strict();
    manifestSchema = import_zod6.z.object({ chapters: import_zod6.z.array(chapterSchema).min(1).max(12), characters: import_zod6.z.array(import_zod6.z.object({ name: import_zod6.z.string().max(100), description: import_zod6.z.string().max(2e3) }).strict()).max(30).default([]) }).strict().superRefine((v, ctx) => {
      const ids = v.chapters.flatMap((c) => c.shots.map((s) => s.id));
      if (new Set(ids).size !== ids.length) ctx.addIssue({ code: "custom", message: "Shot IDs must be unique" });
    });
    policySchema = import_zod6.z.object({
      silentOnly: import_zod6.z.boolean().default(false),
      packageUsage: import_zod6.z.object({ paymentId: import_zod6.z.string(), seconds: import_zod6.z.number().int().positive().max(480) }).optional(),
      packageRequired: import_zod6.z.boolean().default(false),
      commercial: detailedCommercialSchema.default(detailedCommercialSchema.parse({})),
      enabled: import_zod6.z.boolean().default(false),
      longFormEnabled: import_zod6.z.boolean().default(false),
      approvedModelId: import_zod6.z.string().max(100).default(""),
      approvedTextModelIds: import_zod6.z.array(import_zod6.z.string().max(100)).max(30).default([]),
      creditsPerChapter: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      creditsPerRenderMinute: import_zod6.z.number().int().min(1).max(1e4).nullable().default(null),
      maxProjectCredits: import_zod6.z.number().int().min(1).max(1e6).default(1e4),
      maxActivePerUser: import_zod6.z.number().int().min(1).max(10).default(2),
      maxQueuedJobs: import_zod6.z.number().int().min(1).max(1e3).default(100),
      maxWorkers: import_zod6.z.number().int().min(1).max(8).default(2),
      providers: import_zod6.z.object({ image: import_zod6.z.string().max(100).default(""), video: import_zod6.z.string().max(100).default(""), tts: import_zod6.z.string().max(100).default(""), music: import_zod6.z.string().max(100).default("") }).default({ image: "", video: "", tts: "", music: "" }),
      fallbackProviders: import_zod6.z.array(import_zod6.z.string().max(100)).max(10).default([]),
      creditsPerImage: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      creditsPerVoice: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      creditsPerVideoSecond: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      creditsPerMusicMinute: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      creditsPerResearch: import_zod6.z.number().int().min(1).max(1e5).nullable().default(null),
      advancedProviders: import_zod6.z.object({ clone: import_zod6.z.string().max(100).default(""), alignment: import_zod6.z.string().max(100).default(""), transcription: import_zod6.z.string().max(100).default(""), vision: import_zod6.z.string().max(100).default(""), sfx: import_zod6.z.string().max(100).default("") }).default({ clone: "", alignment: "", transcription: "", vision: "", sfx: "" }),
      creditsPerClone: import_zod6.z.number().int().positive().max(1e5).nullable().default(null),
      creditsPerAlignment: import_zod6.z.number().int().positive().max(1e5).nullable().default(null),
      creditsPerTranscription: import_zod6.z.number().int().positive().max(1e5).nullable().default(null),
      creditsPerSemanticReview: import_zod6.z.number().int().positive().max(1e5).nullable().default(null),
      creditsPerSfx: import_zod6.z.number().int().positive().max(1e5).nullable().default(null),
      maxStorageBytesPerUser: import_zod6.z.number().int().min(1e7).max(1e11).default(2e9),
      retentionDays: import_zod6.z.number().int().min(1).max(3650).default(30),
      maxRetries: import_zod6.z.number().int().min(0).max(5).default(2),
      publishingEnabled: import_zod6.z.boolean().default(false),
      presets: import_zod6.z.object({
        SMART: import_zod6.z.object({ videoPercent: import_zod6.z.number().int().min(0).max(100), imagePercent: import_zod6.z.number().int().min(0).max(100) }).default({ videoPercent: 0, imagePercent: 80 }),
        CINEMATIC_HYBRID: import_zod6.z.object({ videoPercent: import_zod6.z.number().int().min(0).max(100), imagePercent: import_zod6.z.number().int().min(0).max(100) }).default({ videoPercent: 40, imagePercent: 50 }),
        FILM_STUDIO: import_zod6.z.object({ videoPercent: import_zod6.z.number().int().min(0).max(100), imagePercent: import_zod6.z.number().int().min(0).max(100) }).default({ videoPercent: 80, imagePercent: 20 })
      }).default({ SMART: { videoPercent: 0, imagePercent: 80 }, CINEMATIC_HYBRID: { videoPercent: 40, imagePercent: 50 }, FILM_STUDIO: { videoPercent: 80, imagePercent: 20 } })
    }).strict();
  }
});

// src/lib/video-factory/mediaAdapters.ts
var mediaAdapters_exports = {};
__export(mediaAdapters_exports, {
  ProviderFailure: () => ProviderFailure,
  boundedBytes: () => boundedBytes,
  generateImage: () => generateImage,
  generateInstrumental: () => generateInstrumental,
  generateSpeech: () => generateSpeech,
  pollVideo: () => pollVideo,
  providerRequest: () => providerRequest,
  submitVideo: () => submitVideo
});
async function boundedBytes(response, maxBytes) {
  if (Number(response.headers.get("content-length")) > maxBytes) {
    await response.body?.cancel();
    throw new FactoryError("PROVIDER_RESPONSE_TOO_LARGE", 502);
  }
  const reader = response.body?.getReader(), chunks = [];
  let size = 0;
  if (reader) while (true) {
    const part = await reader.read();
    if (part.done) break;
    size += part.value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new FactoryError("PROVIDER_RESPONSE_TOO_LARGE", 502);
    }
    chunks.push(part.value);
  }
  return Buffer.concat(chunks);
}
async function providerRequest(provider, path, init, signal) {
  const eleven = provider.adapter.startsWith("ELEVENLABS_");
  const response = await fetch((eleven ? "https://api.elevenlabs.io/v1" : "https://api.openai.com/v1") + path, { ...init, signal, redirect: "error", headers: { ...eleven ? { "xi-api-key": provider.key } : { Authorization: `Bearer ${provider.key}` }, ...init.headers } });
  if (!response.ok) {
    await response.body?.cancel();
    throw new ProviderFailure(`PROVIDER_HTTP_${response.status}`, [400, 401, 403, 404, 413, 422, 429].includes(response.status), [408, 429, 500, 502, 503, 504].includes(response.status));
  }
  return response;
}
async function generateImage(provider, prompt, ratio, signal) {
  if (provider.adapter === "CLOUDFLARE_IMAGE") return { bytes: await (await Promise.resolve().then(() => (init_workersAi(), workersAi_exports))).workersAiImage(provider.model, prompt, signal), mimeType: "image/png", extension: "png" };
  if (provider.adapter === "GEMINI_IMAGE") {
    const response2 = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(provider.model)}:generateContent`, { method: "POST", redirect: "error", signal, headers: { "x-goog-api-key": provider.key, "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ parts: [{ text: prompt }] }], generationConfig: { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: ratio } } }) });
    if (!response2.ok) {
      await response2.body?.cancel();
      throw new ProviderFailure(`PROVIDER_HTTP_${response2.status}`, [400, 401, 403, 404, 413, 422, 429].includes(response2.status), response2.status === 429);
    }
    const data2 = JSON.parse((await boundedBytes(response2, 3e7)).toString());
    const image = data2.candidates?.flatMap((c) => c.content?.parts || []).find((p) => p.inlineData?.mimeType?.startsWith("image/"))?.inlineData;
    if (!image?.data) throw new FactoryError("INVALID_IMAGE_RESPONSE", 502);
    const sharp = (await import("sharp")).default, bytes2 = await sharp(Buffer.from(image.data, "base64"), { limitInputPixels: 4e7 }).png().toBuffer();
    if (bytes2.length > 2e7) throw new FactoryError("IMAGE_TOO_LARGE", 502);
    return { bytes: bytes2, mimeType: "image/png", extension: "png", usage: data2.usageMetadata };
  }
  const response = await request(provider, "/images/generations", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model: provider.model, prompt, n: 1, size: ratio === "9:16" ? "1024x1536" : ratio === "1:1" ? "1024x1024" : "1536x1024", output_format: "png" }) }, signal);
  const data = JSON.parse((await boundedBytes(response, 3e7)).toString());
  if (!data.data?.[0]?.b64_json) throw new FactoryError("INVALID_IMAGE_RESPONSE", 502);
  const bytes = Buffer.from(data.data[0].b64_json, "base64");
  if (bytes.length > 2e7) throw new FactoryError("IMAGE_TOO_LARGE", 502);
  return { bytes, mimeType: "image/png", extension: "png", usage: data.usage };
}
async function generateSpeech(provider, text, voice, signal) {
  if (text.length > 3e3) throw new ProviderFailure("NARRATION_TOO_LONG", true);
  const eleven = provider.adapter === "ELEVENLABS_TTS";
  if (eleven && !/^[a-zA-Z0-9_-]{1,100}$/.test(voice)) throw new ProviderFailure("INVALID_VOICE_ID", true);
  const response = await request(provider, eleven ? `/text-to-speech/${encodeURIComponent(voice)}` : "/audio/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(eleven ? { model_id: provider.model, text } : { model: provider.model, input: text, voice, response_format: "mp3" }) }, signal);
  return { bytes: await boundedBytes(response, 2e7), mimeType: "audio/mpeg", extension: "mp3" };
}
async function generateInstrumental(provider, prompt, seconds, signal) {
  const response = await request(provider, "/music", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ model_id: provider.model, prompt, music_length_ms: Math.min(3e5, Math.max(3e3, seconds * 1e3)), force_instrumental: true }) }, signal);
  return { bytes: await boundedBytes(response, 3e7), mimeType: "audio/mpeg", extension: "mp3", providerJobId: response.headers.get("song-id") || void 0 };
}
async function submitVideo(provider, prompt, portrait, signal) {
  const form = new FormData();
  form.set("model", provider.model);
  form.set("prompt", prompt);
  form.set("seconds", "4");
  form.set("size", portrait ? "720x1280" : "1280x720");
  const response = await request(provider, "/videos", { method: "POST", body: form }, signal);
  const data = JSON.parse((await boundedBytes(response, 1e6)).toString());
  if (!data.id || !/^[a-zA-Z0-9_-]{1,150}$/.test(data.id)) throw new FactoryError("INVALID_VIDEO_JOB_RESPONSE", 502);
  return data.id;
}
async function pollVideo(provider, id, signal) {
  if (!/^[a-zA-Z0-9_-]{1,150}$/.test(id)) throw new FactoryError("INVALID_PROVIDER_JOB_ID", 400);
  const response = await request(provider, `/videos/${encodeURIComponent(id)}`, { method: "GET" }, signal);
  const data = JSON.parse((await boundedBytes(response, 1e6)).toString());
  if (data.status === "failed") throw new FactoryError("VIDEO_PROVIDER_JOB_FAILED", 502);
  if (data.status !== "completed") return { ready: false, progress: data.progress };
  const content = await request(provider, `/videos/${encodeURIComponent(id)}/content`, { method: "GET" }, signal);
  return { ready: true, result: { bytes: await boundedBytes(content, 1e8), mimeType: "video/mp4", extension: "mp4", providerJobId: id } };
}
var ProviderFailure, request;
var init_mediaAdapters = __esm({
  "src/lib/video-factory/mediaAdapters.ts"() {
    "use strict";
    init_domain();
    ProviderFailure = class extends FactoryError {
      constructor(code, rejected, retryable = false) {
        super(code, 502);
        this.rejected = rejected;
        this.retryable = retryable;
      }
    };
    request = providerRequest;
  }
});

// src/lib/cloudflare/workersAi.ts
var workersAi_exports = {};
__export(workersAi_exports, {
  probeWorkersAi: () => probeWorkersAi,
  validWorkersModel: () => validWorkersModel,
  workersAiCredentials: () => workersAiCredentials,
  workersAiImage: () => workersAiImage
});
async function workersAiCredentials() {
  const config = await getCloudflareConfig();
  if (!config.enabled || !config.token || !config.accountId) throw Error("CLOUDFLARE_NOT_CONFIGURED");
  return { accountId: config.accountId, key: decryptSecret(config.token), baseURL: `https://api.cloudflare.com/client/v4/accounts/${config.accountId}/ai/v1` };
}
function validWorkersModel(model) {
  return /^@cf\/[a-zA-Z0-9._-]+\/[a-zA-Z0-9._-]+$/.test(model);
}
async function workersAiImage(model, prompt, signal = AbortSignal.timeout(9e4)) {
  if (!validWorkersModel(model)) throw Error("INVALID_CLOUDFLARE_MODEL");
  const { accountId, key: key2 } = await workersAiCredentials();
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/run/${model}`, { method: "POST", redirect: "error", signal, headers: { Authorization: `Bearer ${key2}`, "Content-Type": "application/json" }, body: JSON.stringify({ prompt: prompt.slice(0, 2048), steps: 4 }) });
  const { boundedBytes: boundedBytes2 } = await Promise.resolve().then(() => (init_mediaAdapters(), mediaAdapters_exports));
  if (!response.ok) {
    await response.body?.cancel();
    throw Error(`CLOUDFLARE_HTTP_${response.status}`);
  }
  const raw = await boundedBytes2(response, 28e6);
  let bytes;
  if (response.headers.get("content-type")?.startsWith("image/")) bytes = raw;
  else {
    const data = JSON.parse(raw.toString());
    if (data.success === false || typeof data.result?.image !== "string") throw Error("INVALID_CLOUDFLARE_IMAGE");
    bytes = Buffer.from(data.result.image, "base64");
  }
  const sharp = (await import("sharp")).default;
  return sharp(bytes, { limitInputPixels: 4e7 }).png().toBuffer();
}
async function probeWorkersAi() {
  const { accountId, key: key2 } = await workersAiCredentials();
  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/ai/models/search?per_page=100`, { headers: { Authorization: `Bearer ${key2}` }, redirect: "error", signal: AbortSignal.timeout(15e3), cache: "no-store" });
  const data = await response.json();
  if (!response.ok || !data.success) throw Error(`CLOUDFLARE_AI_HTTP_${response.status}`);
  return { available: true, models: data.result.map((m) => ({ name: m.name, task: m.task?.name || "" })), paidRequests: 0 };
}
var init_workersAi = __esm({
  "src/lib/cloudflare/workersAi.ts"() {
    "use strict";
    init_config();
    init_secretBox();
  }
});

// src/lib/voice-studio/provider.ts
var import_zod2 = require("zod");
init_prisma();

// src/lib/voice-studio/config.ts
init_prisma();
init_secretBox();

// src/lib/voice-studio/domain.ts
var import_zod = require("zod");
var VoiceError = class extends Error {
  constructor(code, status = 409) {
    super(code);
    this.code = code;
    this.status = status;
  }
};
var settingsSchema = import_zod.z.object({
  enabled: import_zod.z.boolean().default(false),
  version: import_zod.z.number().int().positive().default(1),
  creditsPerInterval: import_zod.z.number().int().min(1).max(1e4).default(45),
  billingInterval: import_zod.z.union([import_zod.z.literal(20), import_zod.z.literal(30)]).default(30),
  maxCharacters: import_zod.z.number().int().min(100).max(2e4).default(2e4),
  maxDurationSeconds: import_zod.z.number().int().min(10).max(60).default(60),
  maxConcurrent: import_zod.z.number().int().min(1).max(4).default(1),
  maxPendingPerUser: import_zod.z.number().int().min(1).max(10).default(3),
  dailyJobs: import_zod.z.number().int().min(1).max(1e3).default(30),
  retentionDays: import_zod.z.number().int().min(1).max(365).default(30),
  allowedPlans: import_zod.z.array(import_zod.z.string().max(30)).max(20).default(["PRO", "BUSINESS", "TEAM", "AGENCY"]),
  allowedModels: import_zod.z.array(import_zod.z.string().max(100)).max(30).default([]),
  allowedVoices: import_zod.z.array(import_zod.z.string().max(100)).max(300).default([]),
  modelUsdPer1k: import_zod.z.record(import_zod.z.string(), import_zod.z.number().nonnegative().max(100)).default({}),
  priceSource: import_zod.z.string().max(500).default(""),
  priceVerifiedAt: import_zod.z.string().datetime().nullable().default(null),
  creditUsd: import_zod.z.number().nonnegative().max(100).nullable().default(null),
  /** Short sample generations for accounts outside allowedPlans, paid from their own credits through the normal ledger. 0 = off. */
  trialGenerations: import_zod.z.number().int().min(0).max(3).default(0),
  trialMaxSeconds: import_zod.z.number().int().min(10).max(60).default(30)
}).strict();
var defaults = settingsSchema.parse({});

// src/lib/voice-studio/config.ts
async function voiceCredentials(override) {
  const row = await prisma.siteSetting.findUnique({ where: { key: "voiceStudioSecret" } });
  const key2 = override || (row ? decryptSecret(row.value) : process.env.ELEVENLABS_API_KEY);
  if (!key2)
    throw new VoiceError("ELEVENLABS_NOT_CONFIGURED", 503);
  const base = (process.env.ELEVENLABS_BASE_URL || "https://api.elevenlabs.io/v1").replace(/\/$/, "");
  const url = new URL(base);
  if (url.protocol !== "https:" || url.username || url.password)
    throw new VoiceError("INVALID_PROVIDER_BASE", 503);
  return { key: key2, base };
}

// src/lib/voice-studio/transport.ts
var import_undici = require("undici");
var cached;
function voiceTransport() {
  const url = process.env.ELEVENLABS_PROXY_URL || process.env.INSTAGRAM_MEDIA_PROXY_URL;
  if (!url) return {};
  if (!cached || cached.url !== url) cached = { url, agent: new import_undici.ProxyAgent(url) };
  return { dispatcher: cached.agent };
}

// src/lib/voice-studio/provider.ts
var SpeechFailure = class extends VoiceError {
  constructor(code, confirmedNoOutput, status = 502) {
    super(code, status);
    this.confirmedNoOutput = confirmedNoOutput;
  }
};
var modelSchema = import_zod2.z.array(import_zod2.z.object({ model_id: import_zod2.z.string(), name: import_zod2.z.string(), can_do_text_to_speech: import_zod2.z.boolean(), languages: import_zod2.z.array(import_zod2.z.object({ language_id: import_zod2.z.string(), name: import_zod2.z.string() })).default([]), max_characters_request_free_user: import_zod2.z.number().optional(), max_characters_request_subscribed_user: import_zod2.z.number().optional(), maximum_text_length_per_request: import_zod2.z.number().optional(), can_use_style: import_zod2.z.boolean().optional(), can_use_speaker_boost: import_zod2.z.boolean().optional() }));
function providerEndpoint(base, path) {
  return path.startsWith("/v2/") ? base.replace(/\/v1$/, "") + path : base + path;
}
async function readOnly(path, secret) {
  const { base, key: key2 } = await voiceCredentials(secret);
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const r = await fetch(providerEndpoint(base, path), { ...voiceTransport(), headers: { "xi-api-key": key2 }, signal: AbortSignal.timeout(12e3), redirect: "error", cache: "no-store" });
      if (!r.ok) {
        const error = await r.json().catch(() => null);
        if (error?.detail?.status === "missing_permissions") {
          const permission = error.detail.message?.match(/permission\s+([a-z_]+)/i)?.[1];
          if (["models_read", "user_read", "voices_read"].includes(permission)) throw new VoiceError(`ELEVENLABS_PERMISSION_${permission.toUpperCase()}`, 503);
        }
        if (r.status >= 500 && attempt === 0) {
          await new Promise((r2) => setTimeout(r2, 300 + Math.random() * 300));
          continue;
        }
        throw new VoiceError(`ELEVENLABS_HTTP_${r.status}`, 503);
      }
      return await r.json();
    } catch (e) {
      if (e instanceof VoiceError || attempt === 1)
        throw new VoiceError(e instanceof VoiceError ? e.code : "ELEVENLABS_UNREACHABLE", 503);
    }
  }
  throw new VoiceError("ELEVENLABS_UNREACHABLE", 503);
}
async function refreshSpeechCatalog(options = {}) {
  const [raw, voiceData, subscription] = await Promise.all([readOnly("/models", options.secret), readOnly("/v2/voices?page_size=100&category=premade", options.secret), readOnly("/user/subscription", options.secret)]);
  const models = modelSchema.parse(raw).filter((m) => m.can_do_text_to_speech).map((m) => ({ id: m.model_id, name: m.name, languages: m.languages.map((l) => ({ id: l.language_id, name: l.name })), maxCharacters: Math.min(...[m.maximum_text_length_per_request, m.max_characters_request_free_user, m.max_characters_request_subscribed_user].filter((x) => !!x && x > 0)), style: !!m.can_use_style, speakerBoost: !!m.can_use_speaker_boost })).filter((m) => Number.isFinite(m.maxCharacters));
  const voices = import_zod2.z.object({ voices: import_zod2.z.array(import_zod2.z.object({ voice_id: import_zod2.z.string(), name: import_zod2.z.string(), category: import_zod2.z.string().optional(), preview_url: import_zod2.z.string().nullable().optional(), labels: import_zod2.z.record(import_zod2.z.string(), import_zod2.z.string()).optional() })) }).parse(voiceData).voices.filter((v) => v.category === "premade").map((v) => ({ id: v.voice_id, name: v.name, preview: v.preview_url?.startsWith("https://") ? v.preview_url : null, labels: v.labels || {} }));
  const catalog = { models, voices, fetchedAt: (/* @__PURE__ */ new Date()).toISOString() };
  if (!models.length || !voices.length) throw new VoiceError("NO_SUPPORTED_VOICES_OR_MODELS", 503);
  if (options.persist !== false) await prisma.siteSetting.upsert({ where: { key: "voiceStudioCatalog" }, create: { key: "voiceStudioCatalog", value: JSON.stringify(catalog) }, update: { value: JSON.stringify(catalog) } });
  return { ...catalog, quota: { used: subscription.character_count ?? null, limit: subscription.character_limit ?? null } };
}
var voiceSettingsSchema = import_zod2.z.object({ stability: import_zod2.z.number().min(0).max(1).optional(), similarity_boost: import_zod2.z.number().min(0).max(1).optional(), style: import_zod2.z.number().min(0).max(1).optional(), use_speaker_boost: import_zod2.z.boolean().optional() }).strict();
async function synthesize(input, onHeaders) {
  const { base, key: key2 } = await voiceCredentials();
  let response;
  try {
    response = await fetch(`${base}/text-to-speech/${encodeURIComponent(input.voiceId)}?output_format=mp3_44100_128`, { ...voiceTransport(), method: "POST", headers: { "xi-api-key": key2, "Content-Type": "application/json" }, body: JSON.stringify({ text: input.text, model_id: input.modelId, language_code: input.language, voice_settings: input.settings }), signal: AbortSignal.timeout(65e3), redirect: "error" });
  } catch {
    throw new SpeechFailure("PROVIDER_OUTCOME_UNKNOWN", false);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new SpeechFailure(`ELEVENLABS_HTTP_${response.status}`, [400, 401, 403, 404, 422, 429].includes(response.status));
  }
  const billed = Number(response.headers.get("character-cost"));
  await onHeaders(response.headers.get("request-id"), Number.isFinite(billed) && billed > 0 ? billed : null);
  if (!response.headers.get("content-type")?.includes("audio/"))
    throw new SpeechFailure("MALFORMED_PROVIDER_AUDIO", false);
  const reader = response.body?.getReader();
  if (!reader)
    throw new SpeechFailure("EMPTY_PROVIDER_AUDIO", false);
  const parts = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done)
        break;
      size += value.length;
      if (size > 12e6) {
        await reader.cancel();
        throw new SpeechFailure("AUDIO_TOO_LARGE", false);
      }
      parts.push(value);
    }
  } catch (e) {
    throw e instanceof SpeechFailure ? e : new SpeechFailure("AUDIO_TRANSFER_UNKNOWN", false);
  }
  if (size < 128)
    throw new SpeechFailure("EMPTY_PROVIDER_AUDIO", false);
  return Buffer.concat(parts);
}

// output/acceptance-provider-smoke.ts
init_workersAi();
var import_node_fs = require("node:fs");
init_prisma();
async function main() {
  const dir = "/tmp/aifekr-acceptance-20261101";
  (0, import_node_fs.mkdirSync)(dir, { recursive: true, mode: 448 });
  const results = [];
  async function run(name, fn) {
    if (process.env.SMOKE_ONLY && name !== process.env.SMOKE_ONLY) return;
    const start = Date.now();
    try {
      results.push({ name, ok: true, ms: Date.now() - start, ...await fn() });
    } catch (e) {
      results.push({ name, ok: false, code: /^[A-Z_0-9]+$/.test(e.code || e.message) ? e.code || e.message : "PROBE_FAILED" });
    }
    console.log(JSON.stringify(results.at(-1)));
  }
  await run("cloudflare-text", async () => {
    const c = await workersAiCredentials();
    const r = await fetch(c.baseURL + "/chat/completions", { method: "POST", headers: { Authorization: "Bearer " + c.key, "Content-Type": "application/json" }, body: JSON.stringify({ model: "@cf/meta/llama-3.3-70b-instruct-fp8-fast", messages: [{ role: "user", content: "Reply with OK." }], max_tokens: 16 }), signal: AbortSignal.timeout(45e3) });
    if (!r.ok) throw Error("HTTP_" + r.status);
    const j = await r.json();
    return { hasText: !!j.choices?.[0]?.message?.content, usage: j.usage };
  });
  await run("cloudflare-image", async () => {
    const b = await workersAiImage("@cf/black-forest-labs/flux-1-schnell", "A small orange geometric cube on a white background, clean product illustration.");
    (0, import_node_fs.writeFileSync)(dir + "/image.png", b, { mode: 384 });
    return { bytes: b.length };
  });
  await run("elevenlabs-voice", async () => {
    const c = await refreshSpeechCatalog({ persist: false });
    const model = c.models.find((m) => m.id === "eleven_flash_v2_5");
    const voice = c.voices[0];
    if (!model || !voice) throw Error("CATALOG_MISSING");
    const b = await synthesize({ text: "Hello from AIFekr.", voiceId: voice.id, modelId: model.id, language: "en", settings: {} }, async () => {
    });
    (0, import_node_fs.writeFileSync)(dir + "/voice.mp3", b, { mode: 384 });
    return { model: model.id, bytes: b.length, characters: 17 };
  });
  (0, import_node_fs.writeFileSync)(dir + "/results.json", JSON.stringify(results, null, 2), { mode: 384 });
  await prisma.$disconnect();
}
main().catch(() => {
  console.error("SMOKE_ABORTED");
  process.exitCode = 1;
});
