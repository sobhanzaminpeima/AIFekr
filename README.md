<div align="center">

<img src="public/logo.svg" alt="AiFekr Logo" width="80" />

# AiFekr — AI Platform

### Chat • Image • Video • Music • Business AI Tools

[![Next.js](https://img.shields.io/badge/Next.js-16.4.6-black?logo=next.js)](https://nextjs.org)
[![TypeScript](https://img.shields.io/badge/TypeScript-5-blue?logo=typescript)](https://typescriptlang.org)
[![Prisma](https://img.shields.io/badge/Prisma-5-2D3748?logo=prisma)](https://prisma.io)
[![Tailwind CSS](https://img.shields.io/badge/Tailwind-3-38bdf8?logo=tailwindcss)](https://tailwindcss.com)
[![Multi-Provider AI](https://img.shields.io/badge/AI-Multi--Provider_Router-ea580c)](#ai-router)

**[🌐 Live Demo](https://aifekr.com/)**

</div>

---

## Recent updates (December 2026)

- **Search and AI visibility.** `robots.txt` allows search and user-fetch AI bots and blocks training crawlers such as GPTBot and ClaudeBot. The release also adds `/llms.txt` and IndexNow submission. An admin report at `/admin/ai-visibility` shows crawler hits, AI referrals and Google Search Console queries for aifekr.com.
- **Accounting.**
  - Voice accounting turns a sentence or recording into a draft for review.
  - Invoices support quotes, partial payments and a public link with a QR code.
  - Also added: inventory and purchase orders, cheques, fixed assets, branch reports, tax packs, and Holoo/Sepidar import.
- **Short-term rentals.** Airbnb iCal sync, Airbnb/Booking.com CSV import, an all-units calendar and P&L, and an AI host assistant that turns notes and receipts into expenses and bookings.
- **Real Estate OS.** Lead import, a developer catalog, Smart Import with review, an agent site with share links, an inbox, automations, a commission ledger, and the Business Doctor daily and weekly reports.
- **AIFekr Connect.** OAuth 2.1 and an MCP endpoint that expose CRM and property tools to external AI apps.
- **Payments.** USDT checkout through BluPay. Deals carry their own currency.
- **Admin.**
  - Admins can set a user's password; the change is audited.
  - Only a super admin can reset a super admin's password.
  - An owner digest summarizes new sign-ups.
- **Reliability.** Image generation falls back to Fal and transcription falls back to Groq Whisper when the primary provider refuses.

## Video Factory

The [Gaming Shorts pilot](docs/releases/gaming-shorts-pilot-2026-11-23.md) adds a separate request type for three team-reviewed vertical clips from an owned gameplay file. It includes resumable uploads, single-use paid entitlements and private multi-file delivery. The preparation script leaves its offer inactive and unpriced pending approval of the price and public sample.

The [YouTube campaign](https://aifekr.com/youtube) offers two single-film purchases. The landing page reads the current toman prices from the package catalog. Both plans cover a ten-minute film with a 30-day redemption window.

| Package | Launch price | Customer workflow |
| --- | ---: | --- |
| `VF_AUTO_10` | 12,490,000 toman | Start a project, review its script and scenes, then generate and download the film. |
| `VF_ECONOMY_10` | 9,990,000 toman | Submit a topic and YouTube channel. The team delivers the video, thumbnail and publishing metadata within the advertised 1–2 days. |

The payment callback uses the verified purchase to select the workflow. Redeeming either one-film package does not require a second wallet payment. Administrators review manual orders under `/admin/users/requests`, approve them, upload the files, and explicitly notify the customer. The customer can preview and download their delivery at `/settings?tab=economy`. Email delivery uses the notification queue and Resend.

Campaign attribution uses the registered identifiers `youtube_factory`, `instagram_aifekr_live_launch` and `instagram_aifekr_voice_launch`. Review their status and tracked visits in the [growth dashboard](https://aifekr.com/admin/customer-growth#campaigns).

**Verification as of November 19, 2026.** Package pricing, redemption and callback handling passed automated tests. The public YouTube landing and both sign-in redirects were checked in production. A real bank payment through to final delivery, receipt of customer email, and a ten-minute Google Flow render with character references and interruption recovery still require end-to-end verification. See the [Flow worker guide](tools/flow-worker-extension/README.md) for setup.

The [AIFekr UI repository](https://github.com/sobhanzaminpeima/AIFekr_UI) contains the customer and admin interfaces. Administrator access requires an authorized account.

## About

**AiFekr** is a full-featured AI platform that combines ChatGPT-style streaming chat, image/video/music generation, and specialized business AI tools — all with complete Persian (RTL) and English (LTR) bilingual support.

---

## Features

### 🔀 AI Router — automatic provider fallback

The platform never depends on a single AI provider.  
`src/lib/ai/router.ts` tries providers in priority order and falls back
automatically when one errors, rate-limits, or takes >10 s to deliver its
first token.

| Provider | Default priority | Strengths |
|----------|-----------------|-----------|
| Anthropic Claude | 1st | general, creative, business |
| OpenAI GPT | 2nd | code, complex reasoning |
| Google Gemini | 3rd | translation, factual, fast |
| DeepSeek | 4th | math, code |

**How it works**

1. The router detects the prompt *category* (code / math / creative / …) and
   picks the best provider for that category.
2. If that provider fails, the next healthy provider is tried automatically.
3. Every fallback event is written to `ProviderFallbackLog` in the database.
4. The **Admin → Provider Fallback Log** page (`/admin/provider-fallback`)
   shows which providers failed, how often, and what categories triggered it.

**Environment variables**

```bash
AI_PROVIDER_PRIORITY="claude,openai,gemini,deepseek"  # override order
FORCE_PROVIDER_FAILURE="claude"                        # test fallback locally
```

**Testing fallback**

```bash
FORCE_PROVIDER_FAILURE=claude npx ts-node scripts/test-router-fallback.ts
# Expected: router skips claude, succeeds with openai (or next healthy provider)
```

---

### 🤖 AI Chat
- Streaming chat via the multi-provider router (real-time SSE, token-by-token)
- **Voice input** — send messages by speaking (Web Speech API)
- **Voice output** — have AI responses read aloud (TTS)
- Conversation history with automatic titling
- Full Markdown, code blocks, and table rendering

### 🎨 Content Generation
- **Image Generation** — via Fal.ai and Replicate
- **Video Generation** — AI video models
- **Music Generation** — AI-powered music creation

### 🏢 Business AI Tools

| Tool | Description |
|------|-------------|
| 🩺 Business Doctor | SWOT analysis, KPI recommendations, action plans |
| 👔 CEO Advisor / Orchestrator | Strategic decision-making, multi-agent task orchestration |
| 🔍 SEO Workspace | Rule-based URL audit, agent pipeline with AI auto-fix, Google Search Console integration (OAuth, real analytics dashboard, structured data audit) |
| 📱 Social Media Agent | Platform-optimized post generation, Instagram automation suite (see below) |
| 📊 CRM | Full pipeline CRM — contacts, deals, products, invoices, contracts, projects, team roles, lead-source reporting, calendar & analytics views |
| 🌐 Website Designer | Generate a complete website with downloadable HTML |
| 🏭 Industry Packs | Specialized AI agent teams for 8 industry verticals |
| 🎯 AI Meeting Room | Simulate a strategic meeting with multiple AI agents |

### 📸 Instagram Automation Suite

A full growth toolkit built on Meta's **Instagram API with Instagram Login** (`src/lib/instagram.ts`, `src/app/api/social/instagram/*`, `src/app/api/webhooks/instagram/route.ts`):

- **4-step post wizard** — AI-generated, recreated from a sample post, manually written, or a 7-day content calendar, with a Jalali (Persian) date/time picker for scheduling
- **Page analytics & AI growth report** — follower/media trend charts (daily snapshot cron), recent-post engagement, and a branded AI-generated report (follower trend, content performance, page health, content strategy, ad ideas, 30-day action plan) with print/PDF export
- **Comment → DM auto-reply campaigns** (ManyChat-style, built natively — no separate Postgres/Redis stack):
  - Multi-keyword matching per campaign (comma-separated)
  - Optional **per-post targeting** — scope a campaign to one specific post/reel, or leave it open to all posts
  - `{username}` personalization token in the DM and public reply
  - Up to 2 **tracked short links** per campaign with click-count (CTR) analytics
  - Optional **Follow Gate** — withholds the DM behind a self-reported "I followed ✅" button (Meta exposes no API to check an arbitrary commenter's follow status, so this uses an interactive postback button instead)
  - Self-comment filtering (never replies to the account's own comments)
  - Per-account rate limiting (Meta's documented 750 private-replies/hour cap)
  - Idempotent webhook handling (dedupes Meta's retry deliveries) with a full sent/skipped/failed log per campaign
  - Auto-subscribes each newly connected account to comment webhooks via the Graph API (`subscribed_apps`) — the step most DIY integrations miss

### 💳 Payments

- **Zarinpal** (Iranian payment gateway) integration — merchant ID and sandbox mode are editable live from the admin panel (DB-backed, env-var fallback), with a dev-mode simulator when no merchant ID is configured
- Checkout is wired in from three entry points: the landing page pricing section, an always-visible "Add Credits" button in the chat header, and the plans page — new users are routed straight into checkout right after registration

### 🌐 Bilingual (FA / EN)
- Full **Persian (RTL)** and **English (LTR)** support
- Page direction switches automatically with language
- All UI labels, prompts, and messages are localized

### 💰 Multi-Currency
- Supports USD, EUR, AED, GBP, IRR
- Automatic price conversion with configurable exchange rates

### 🔐 Authentication
- Email + password registration and login
- Secure JWT cookies
- Plan tiers: Free, Basic, Pro, Team
- Credits system for each AI operation

### ⚙️ Admin Panel
- User management, conversation logs, credit top-ups
- Per-user AI plan expiry management (including clearing an expiry for an intentionally unlimited plan)
- Industry pack management
- Site settings with DB persistence (name, currency, language, email)
- Role-based access: ADMIN, SUPER_ADMIN

---

## Tech Stack

```
Frontend:    Next.js 16.4.6 (App Router) + TypeScript + Tailwind CSS
Backend:     Next.js API Routes (Edge + Node.js)
Database:    SQLite (better-sqlite3) via Prisma ORM
AI:          Multi-provider router (Claude / OpenAI GPT / Google Gemini / DeepSeek)
             with automatic fallback — see src/lib/ai/router.ts
Media:       Fal.ai (image/video), Replicate
Auth:        JWT (jsonwebtoken) + bcryptjs
Storage:     AWS S3 / Cloudflare R2
Deployment:  Ubuntu 22.04 + PM2 (port 3003)
```

---

## Quick Start

### Prerequisites
- Node.js 18+
- npm 9+

### Installation

```bash
# Clone the repository
git clone https://github.com/inexpoaiagent/AIFekr.git
cd AIFekr

# Install dependencies
npm install

# Set up environment variables
cp .env.example .env.local
# Fill in your API keys in .env.local

# Set up the database
npx prisma generate
npx prisma migrate dev
npm run db:seed

# Start the development server
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

---

## Environment Variables

Create a `.env.local` file with the following:

```env
# Database
DATABASE_URL="file:./prisma/dev.db"

# Auth
JWT_SECRET="your-secret-key-here"

# ── AI Provider Router ─────────────────────────────────────────────────────
# Priority order — the router tries providers left-to-right, falling back
# automatically on error or >10 s first-token timeout (src/lib/ai/router.ts)
AI_PROVIDER_PRIORITY="claude,openai,gemini,deepseek"

# Anthropic Claude (primary)
ANTHROPIC_API_KEY="sk-ant-..."
CLAUDE_MODEL="claude-haiku-4-5-20251001"

# OpenAI GPT (fallback 1)
OPENAI_API_KEY="sk-..."
OPENAI_MODEL="gpt-4o-mini"

# Google Gemini (fallback 2)
GOOGLE_API_KEY="AIza..."
GEMINI_MODEL="gemini-2.0-flash"

# DeepSeek (fallback 3)
DEEPSEEK_API_KEY="sk-..."
DEEPSEEK_MODEL="deepseek-chat"

# Force a provider to be skipped — useful for local fallback testing
# FORCE_PROVIDER_FAILURE="claude"

# Media Generation — Optional
FAL_KEY="..."
REPLICATE_API_TOKEN="r8_..."

# Storage — Optional
AWS_ACCESS_KEY_ID="..."
AWS_SECRET_ACCESS_KEY="..."
AWS_REGION="..."
AWS_BUCKET_NAME="..."

# Email — Optional
SMTP_HOST="smtp.gmail.com"
SMTP_PORT="587"
SMTP_USER="your@email.com"
SMTP_PASS="your-app-password"

# ── Instagram Automation — Optional ────────────────────────────────────────
# From the Meta app dashboard → "Instagram API" → "API setup with Instagram
# login". App Review is only required to open comment→DM campaigns to users
# who aren't added as Instagram Testers on the app.
INSTAGRAM_APP_ID="..."
INSTAGRAM_APP_SECRET="..."
INSTAGRAM_WEBHOOK_VERIFY_TOKEN="..."  # set in the same Meta webhook config screen

# ── Zarinpal Payments — Optional ───────────────────────────────────────────
# Editable live from /admin/settings once the app is running — these are
# just the initial/fallback values.
ZARINPAL_MERCHANT_ID="..."
ZARINPAL_SANDBOX="false"
```

---

## Project Structure

```
src/
├── app/
│   ├── (dashboard)/          # Protected dashboard pages
│   │   ├── chat/             # AI Chat
│   │   ├── image/            # Image generation
│   │   ├── video/            # Video generation
│   │   ├── music/            # Music generation
│   │   ├── business-doctor/  # Business Doctor
│   │   ├── ceo/              # CEO Advisor
│   │   ├── seo/              # SEO Workspace
│   │   ├── social/           # Social Media Agent
│   │   ├── website-designer/ # Website Designer
│   │   ├── industry/         # Industry Packs
│   │   ├── meeting/          # AI Meeting Room
│   │   └── settings/         # User settings
│   ├── admin/                # Admin panel (ADMIN role required)
│   ├── api/                  # API routes
│   │   ├── auth/             # Login, register, logout
│   │   ├── chat/             # Streaming chat endpoint
│   │   ├── admin/            # Admin APIs
│   │   └── ...
│   ├── login/
│   ├── register/
│   └── page.tsx              # Landing page
├── components/
│   ├── chat/                 # ChatInterface (voice in/out)
│   ├── landing/              # DemoChat animated section
│   ├── layout/               # Sidebar (bilingual)
│   └── ui/                   # LanguageSwitcher, CurrencySelector
├── lib/
│   ├── auth/                 # JWT helpers
│   ├── db/                   # Prisma client
│   ├── i18n/                 # FA/EN translation dictionaries
│   └── currency.ts           # Multi-currency utilities
└── prisma/
    ├── schema.prisma
    └── seed.ts               # Initial data (users, industry packs)
```

---

## Industry Packs

8 purpose-built AI agent teams for specific industries:

| Industry | Agents |
|----------|--------|
| 🏗 Construction & Contracting | 5 |
| 🏠 Real Estate | 5 |
| 🏥 Clinic & Healthcare | 5 |
| 🍽 Restaurant & Café | 5 |
| 🎓 University & Education | 5 |
| 🛒 E-Commerce | 5 |
| ⚖ Law Firm | 5 |
| 🏨 Hotel & Tourism | 5 |

---

## Deployment

### VPS with PM2

```bash
# Build for production
npm run build

# Start with PM2
pm2 start npm --name "ai-platform" -- start -- -p 3003
pm2 save
pm2 startup
```

### Production Environment Variables

```bash
DATABASE_URL="file:/var/www/ai-platform/prisma/prod.db"
JWT_SECRET="your-strong-256-bit-secret"
ANTHROPIC_API_KEY="sk-ant-..."
```

### Student workspace

The `/student` workspace includes a persistent study timer that stays available
while navigating the signed-in dashboard. Pauses and resumes are recorded with
the study session and included in study reports. Study groups can optionally be
associated with one of the student's own courses. The planner accepts exam and
task dates using a locale-aware date input. The workspace adapts its navigation
and actions for narrow mobile screens; dashboard pages support pull-to-refresh,
and the active study timer stays above the mobile navigation. See
[`docs/student-module-status.md`](docs/student-module-status.md) for the module
scope, migration, and verification details.

The current student schema change is additive and lives in
`prisma/migrations/20261003_student_timer_pauses_and_group_course/`. Back up the
production database before applying it, and use the repository's deployment
procedure against the production database URL rather than a developer database.

---

## Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature/amazing-feature`
3. Commit your changes: `git commit -m 'Add amazing feature'`
4. Push to the branch: `git push origin feature/amazing-feature`
5. Open a Pull Request

---

## License

MIT License — free for personal and commercial use.

---

<div align="center">

Built with ❤️ by the **AiFekr** team

[Live Demo](http://193.162.129.138) · [Report a Bug](https://github.com/inexpoaiagent/AIFekr/issues) · [Request a Feature](https://github.com/inexpoaiagent/AIFekr/issues)

</div>

## FIT workspace, marketplace and billing (October 2026)
AIFekr FIT is integrated into the platform shell at `/fitness`, with the shared sidebar language selector. It includes a daily dashboard, saved coach/program choices, real workout logs, rolling weekly/monthly reports, advanced programs and admin-granted independent access.

- Marketplace: `/fitness/marketplace`; admin: `/admin/fitness/marketplace`.
- User access: Admin → Users → user profile → AIFekr FIT. Grants are time-limited and audited; health profiles still require genuine user consent.
- Billing: Admin package editor is the source for public catalogs. Future quote base prices: Growth USD 129/329/599, Scale USD 149/349/649, Student TRY 1199.99/2799.99, FIT USD 49.99/134.99/239.99. Terms are monthly/quarterly/semiannual where configured. Historical invoices and locked purchase snapshots are preserved.
- Affiliate commission applies to each successful referred purchase exactly once; welcome-credit bonus is still one-time. Seller fees are separately configurable. Bank transfers support persistent receipt recovery.
- Required additive migrations: `20261011140000_fit_dynamic_billing`, `20261012024500_business_credit_allocation`, `20261012150000_fit_marketplace`, `20261012180000_advanced_fit_programs`, `20261012200000_fit_access_pricing`. Run `prisma migrate deploy`; never reset production.
- Configure XE in Admin → Billing → Rates. Toman is manually approved with expiry; official IRR is not substituted for the free-market rate. Keep provider secrets server-side.
- Set persistent `FIT_PRIVATE_UPLOAD_DIR` outside public roots. Schedule authenticated `/api/cron/fitness-marketplace` for abandoned bank-order holds and `/api/cron/billing-rates` for provider refresh.
- Refunds/payouts are externally performed and audited by administrators; automatic bank transfers, carrier integration, tax automation and full PWA background synchronization are not claimed.
- See [delivery notes](docs/fit-pricing-release.md) for detailed architecture, limitations and deployment safeguards. The current branch is `codex/fit-dynamic-billing`; production deployment status must be verified separately from GitHub publication.


### Video Factory package billing

Video Factory includes dedicated draft creator packages, verified-payment quotas (video count and production minutes), an eight-minute maximum per video, and exact-once technical-failure credit refunds. See [package operations](docs/video-factory/packages.md). Sales and unverified supplier rates remain locked pending owner approval.

The 2026-10-19 draft pipeline uses Claude direction, Gemini declarative scene animation, Nano Banana 2 images, ElevenLabs voice/music and trusted Remotion/FFmpeg rendering. Admin economics includes official supplier rate sources, explicit usage/overhead assumptions, a minimum 50% gross-margin floor and draft-only repricing. No Argon or external generated-video API is selected. Native providers and package sales remain disabled; no paid smoke test has been run.

Published package retail amounts can be fixed separately for USD, TRY, IRT and EUR in Admin → Packages. Catalog and checkout use the same stored amounts; historical quotes and invoices are unchanged. Run `scripts/freeze-published-prices.cjs` once after taking a database backup to initialize amounts from recorded rates. Video package prices can be public while checkout remains unavailable until production is operational.

Run `scripts/link-codecraft-llm-manager.cjs` to expose existing CodeCraft text models in the main LLM Manager. These entries reference the encrypted Video Factory credential vault and start disabled; no secret is copied into responses and no paid test runs automatically. Direct Gemini and ElevenLabs access from the current production server returned HTTP 403, so real end-to-end video delivery is still blocked pending restored supplier access.

Cloudflare infrastructure credentials are managed at `/admin/cloudflare`. The API token is encrypted at rest, excluded from generic settings responses, and can be replaced without exposing the saved value. `/api/integrations/cloudflare/status` provides authenticated workspace users with connection availability only; account identifiers and credentials remain admin-only. Connection verification checks both token validity and access to the configured account.

Workers AI has an independent permission probe at `/api/admin/cloudflare/workers-ai`. Account Settings Read is not required to invoke Workers AI. `scripts/register-workers-ai.cjs` links the existing encrypted credential to a Llama text model and FLUX image model in the normal model pickers, so existing generation credit reservation/refund paths apply. Video Factory also supports explicit `CLOUDFLARE_TEXT` and `CLOUDFLARE_IMAGE` adapters. Video-provider routing and sales remain separately controlled; the registration script does not enable video sales. The authorized smoke operator script requires `AIFEKR_PAID_SMOKE_APPROVED=true` and performs at most one bounded chapter completion and one image generation before a local video render.
# AIFekr PLAY

The integrated free arcade is available at `/play`; administration is at `/admin/play`. Six games share existing users and server-verified scoring, separate XP, rankings and reviewed free competitions. Installation, API routes, security limits and verification are documented in [docs/play.md](docs/play.md).

# Chat Starter launch

SEO release (2026-10-22): public canonicals, hreflang and sitemap use the production identity `https://aifekr.com`, independent of a local build URL. Public chat guide: `/ai-chat`. Interactive/account pages are noindex. Keyword map and audit: `docs/seo-audit-20261022.md`; reusable audit prompt: `docs/seo-master-prompt-fa.md`. Direct OpenAI chat uses the approved GPT-5 mini adapter; configuration is explicit via `scripts/configure-openai-chat.cjs` and reuses the server environment key without storing plaintext credentials in model rows.

Current entry flow: **Start → `/explore` public preview → sign in on first send → `/choose-plan`**. Four categories (Business, Student, Fitness, AI Chat) share published package data across landing, pricing and platform. AI Chat starts with a free option, then Eco 199,000 / Plus 499,000 / Pro 1,499,000 Toman per 30 days. These are AIFekr packages using available configured models. Apply `20261021230000_platform_entry`, then run `scripts/configure-platform-entry.cjs` after deployment. It preserves admin price edits and sets guest inference allowance to zero.

The public `/start` offer is managed in Admin → Packages. Initial allocation: 200,000 Toman, 30 days, 100 chat credits. `/chat` supports three guest messages when enabled in Admin → AI Chat. Paid starter access and free PLAY competitions are independent. See [launch, migration and fulfillment notes](docs/chat-starter-launch.md).

