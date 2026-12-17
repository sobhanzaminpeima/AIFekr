#!/usr/bin/env node
/**
 * Imports a prepared developer-catalog bundle (bundle.json + image files) into the shared catalog.
 *
 *   node scripts/import-catalog-bundle.cjs <bundle-dir>            # dry run: validates, writes nothing
 *   node scripts/import-catalog-bundle.cjs <bundle-dir> --apply    # uploads images to R2 and writes rows
 *
 * Everything lands as reviewState "pending_review", submittedBy "import:claude", so an admin must approve
 * developer and project in /admin/real-estate-catalog before any customer sees it (four-eyes kept).
 * Unit status is confirmed as of the price list date (project.listedAt, else import time): "available" shows live for 72h,
 * then as "available per list of <date>"; sold/reserved always show.
 * Re-running is idempotent: developers/projects match by slug, units by (project, unit key).
 *
 * bundle.json:
 * { "developers": [ { "name", "country?", "website?", "projects": [ { "name", "city?", "district?", "country?",
 *   "marketCategory": "off_plan|new_build|resale|rental", "constructionStatus?": "planned|under_construction|ready|completed",
 *   "deliveryDate?": "YYYY-MM-DD", "description?", "visibility?": "all|granted", "images?": ["file.jpg"],
 *   "units?": [ { "key", "category?": "apartment|villa|land|commercial", "floor?", "bedrooms?", "bathrooms?",
 *   "area?", "areaUnit?": "sqm|sqft", "price?": "123000", "currency?": "EUR", "status?": "available|reserved|sold|unavailable|unknown" } ] } ] } ] }
 */
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const dir = process.argv[2];
const apply = process.argv.includes("--apply");
if (!dir) { console.error("usage: import-catalog-bundle.cjs <bundle-dir> [--apply]"); process.exit(2); }

const MARKET = ["off_plan", "new_build", "resale", "rental"];
const CONSTRUCTION = ["planned", "under_construction", "ready", "completed"];
const UNIT_CAT = ["apartment", "villa", "land", "commercial"];
const STATUS = ["available", "reserved", "sold", "unavailable", "unknown"];
const IMG = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
const DOCS = { ".pdf": "application/pdf" };
const MAX_IMG = 8 * 1024 * 1024;

const slugify = (s) => s.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "").slice(0, 80) || crypto.randomUUID().slice(0, 8);
const str = (v, max = 200) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
const int = (v) => (Number.isInteger(Number(v)) && v !== null && v !== "" && v !== undefined ? Number(v) : null);
const num = (v) => (v !== null && v !== "" && v !== undefined && Number.isFinite(Number(v)) ? Number(v) : null);

function validate(bundle) {
  const errors = [];
  if (!Array.isArray(bundle.developers) || !bundle.developers.length) errors.push("developers[] is required");
  for (const [di, d] of (bundle.developers || []).entries()) {
    if (!str(d.name)) errors.push(`developers[${di}].name missing`);
    for (const [pi, p] of (d.projects || []).entries()) {
      const at = `${d.name} / projects[${pi}]`;
      if (!str(p.name)) errors.push(`${at}.name missing`);
      if (!MARKET.includes(p.marketCategory)) errors.push(`${at}.marketCategory must be one of ${MARKET}`);
      if (p.constructionStatus && !CONSTRUCTION.includes(p.constructionStatus)) errors.push(`${at}.constructionStatus invalid`);
      if (p.deliveryDate && Number.isNaN(new Date(p.deliveryDate).getTime())) errors.push(`${at}.deliveryDate invalid`);
      for (const img of p.images || []) {
        const f = path.join(dir, img);
        if (!path.resolve(f).startsWith(path.resolve(dir))) errors.push(`${at} image outside bundle: ${img}`);
        else if (!fs.existsSync(f)) errors.push(`${at} image missing: ${img}`);
        else if (!IMG[path.extname(f).toLowerCase()]) errors.push(`${at} image type not allowed: ${img}`);
        else if (fs.statSync(f).size > MAX_IMG) errors.push(`${at} image over 8MB: ${img}`);
      }
      for (const doc of p.documents || []) {
        const f = path.join(dir, doc.file || "");
        if (!str(doc.name)) errors.push(`${at} document name missing`);
        else if (!path.resolve(f).startsWith(path.resolve(dir)) || !fs.existsSync(f)) errors.push(`${at} document missing: ${doc.file}`);
        else if (!DOCS[path.extname(f).toLowerCase()]) errors.push(`${at} document must be PDF: ${doc.file}`);
        else if (fs.statSync(f).size > 15 * 1024 * 1024) errors.push(`${at} document over 15MB: ${doc.file}`);
      }
      const keys = new Set();
      for (const [ui, u] of (p.units || []).entries()) {
        if (!str(u.key, 60)) errors.push(`${at}.units[${ui}].key missing`);
        else if (keys.has(u.key)) errors.push(`${at} duplicate unit key ${u.key}`);
        else keys.add(u.key);
        if (u.category && !UNIT_CAT.includes(u.category)) errors.push(`${at}.units[${ui}].category invalid`);
        if (u.status && !STATUS.includes(u.status)) errors.push(`${at}.units[${ui}].status invalid`);
        if (u.price != null && u.price !== "" && !/^\d+(\.\d{1,2})?$/.test(String(u.price))) errors.push(`${at}.units[${ui}].price must be a plain number`);
      }
    }
  }
  return errors;
}

async function main() {
  const bundle = JSON.parse(fs.readFileSync(path.join(dir, "bundle.json"), "utf8"));
  const errors = validate(bundle);
  const projects = bundle.developers.flatMap((d) => d.projects || []);
  console.log(`developers=${bundle.developers.length} projects=${projects.length} units=${projects.reduce((s, p) => s + (p.units || []).length, 0)} images=${projects.reduce((s, p) => s + (p.images || []).length, 0)}`);
  if (errors.length) { console.error("INVALID\n" + errors.join("\n")); process.exit(1); }
  if (!apply) { console.log("DRY_RUN_OK (nothing written; add --apply)"); return; }

  require("@next/env").loadEnvConfig(process.cwd());
  for (const k of ["R2_ACCOUNT_ID", "R2_ACCESS_KEY_ID", "R2_SECRET_ACCESS_KEY", "R2_BUCKET_NAME", "R2_PUBLIC_URL"]) {
    if (!process.env[k]) { console.error(`missing env ${k} (public URL required so links never expire)`); process.exit(1); }
  }
  const { S3Client, PutObjectCommand } = require("@aws-sdk/client-s3");
  const s3 = new S3Client({ region: "auto", endpoint: `https://${process.env.R2_ACCOUNT_ID}.r2.cloudflarestorage.com`,
    credentials: { accessKeyId: process.env.R2_ACCESS_KEY_ID, secretAccessKey: process.env.R2_SECRET_ACCESS_KEY } });
  const { PrismaClient } = require("@prisma/client");
  const prisma = new PrismaClient();
  const ACTOR = "import:claude";
  const now = new Date();

  async function upload(file, devSlug) {
    const buf = fs.readFileSync(path.join(dir, file));
    const hash = crypto.createHash("sha256").update(buf).digest("hex").slice(0, 16);
    const key = `catalog/${devSlug}/${hash}${path.extname(file).toLowerCase()}`;
    await s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME, Key: key, Body: buf, ContentType: IMG[path.extname(file).toLowerCase()] || DOCS[path.extname(file).toLowerCase()] }));
    return `${process.env.R2_PUBLIC_URL.replace(/\/$/, "")}/${key}`;
  }

  try {
    for (const d of bundle.developers) {
      const devSlug = slugify(d.name);
      const dev = await prisma.catalogDeveloper.upsert({
        where: { slug: devSlug },
        create: { name: str(d.name), slug: devSlug, country: str(d.country, 60), website: str(d.website, 300), reviewState: "pending_review", submittedBy: ACTOR },
        update: { country: str(d.country, 60) ?? undefined, website: str(d.website, 300) ?? undefined },
      });
      for (const p of d.projects || []) {
        const images = [];
        for (const img of p.images || []) images.push(await upload(img, devSlug));
        const documents = [];
        for (const doc of p.documents || []) documents.push({ name: str(doc.name, 120), url: await upload(doc.file, devSlug) });
        const projSlug = `${devSlug}--${slugify(p.name)}`;
        const data = {
          name: str(p.name), country: str(p.country, 60), city: str(p.city, 80), district: str(p.district, 80),
          marketCategory: p.marketCategory, constructionStatus: p.constructionStatus || null,
          deliveryDate: p.deliveryDate ? new Date(p.deliveryDate) : null, description: str(p.description, 8000),
          images: JSON.stringify(images), documents: JSON.stringify(documents), visibility: p.visibility === "granted" ? "granted" : "all",
          sourceKind: "drive", sourceRef: "claude-import", lastSyncedAt: now,
        };
        const proj = await prisma.catalogProject.upsert({
          where: { slug: projSlug },
          create: { ...data, slug: projSlug, developerId: dev.id, reviewState: "pending_review", submittedBy: ACTOR },
          // An already-approved project goes back to review when its content changes.
          update: { ...data, reviewState: "pending_review", submittedBy: ACTOR },
        });
        const listedAt = p.listedAt && !Number.isNaN(new Date(p.listedAt).getTime()) ? new Date(p.listedAt) : now;
        for (const u of p.units || []) {
          const ud = { category: u.category || null, floor: int(u.floor), bedrooms: int(u.bedrooms), bathrooms: int(u.bathrooms),
            area: num(u.area), areaUnit: u.areaUnit === "sqft" ? "sqft" : u.area != null ? "sqm" : null,
            priceAmount: u.price != null && u.price !== "" ? String(u.price) : null, currency: str(u.currency, 3),
            status: u.status || "unknown", observedAt: now, confirmedAt: listedAt, missingSince: null };
          await prisma.catalogUnit.upsert({ where: { projectId_sourceUnitKey: { projectId: proj.id, sourceUnitKey: u.key } }, create: { ...ud, projectId: proj.id, sourceUnitKey: u.key }, update: ud });
        }
        console.log(`IMPORTED ${d.name} / ${p.name} images=${images.length} units=${(p.units || []).length}`);
      }
    }
    console.log("IMPORT_OK — approve developers and projects in /admin/real-estate-catalog");
  } finally {
    await prisma.$disconnect();
  }
}
main().catch((e) => { console.error(e); process.exit(1); });
