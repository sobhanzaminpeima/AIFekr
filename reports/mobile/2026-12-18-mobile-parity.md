# AIFekr mobile parity: audit, gap matrix and first build pass (2026-12-18)

Branch `feat/mobile-super-app`, worktree `aifekr-mobile-superapp-20261105`. Local commits only. Nothing was pushed, built for a store, or submitted.

## 1. Bringing the branch up to date
- Merged `origin/main` at `1e55843e`, the latest backend release. The branch had been 338 commits behind. The merge was clean, with no conflicts. Merge commit: `c584e21a`.
- The UI v2 repo (`aifekr-ui-sms-manage-20261216`, `29fee8b`) is a separate SPA. The mobile app talks only to the backend API, so it needs nothing from the UI repo.
- Environment fixes. Neither is committed, and neither changes code:
  - `mobile/node_modules` was missing, so I ran `npm ci --ignore-scripts` in `mobile/`.
  - The root `node_modules` junction was gone. It now points to `aifekr-sms-manage-20261216/node_modules`.

## 2. Auth check (no change made)
`requireAuth` in `src/lib/auth/middleware.ts` accepts the mobile Bearer session (`mobileIdentity`) the same way it accepts the web cookie. So the normal `/api/*` feature routes work from the app with the same user, tenant, plan gates and credit charges as the web. The new screens call only those existing routes. No backend code, billing rule or credit rule was changed.

## 3. Gap matrix
Status key:
- **C** = complete native screen.
- **P** = partial (native, but less than the web).
- **M** = missing (the app only opens the web page).

| Area | Web module | Before | Now | Notes |
|---|---|---|---|---|
| Chat & assistant | FIKA chat, voice question | C | C | `/api/mobile/v1/chat`, cost confirmation |
| | Live (voice) | P | P | Turn mode only. Realtime PCM still needs a native module. |
| | 7 assistants (teacher, doctor, translator, chef, fitness, travel, code) | M | P | **New**: each opens FIKA chat with a role prompt in fa/en/tr. The user still sends the message and confirms the cost. There is no dedicated assistant UI like the web's. |
| Agents | Agents & automation | M | M | `/api/agents/workspace`. Not built. |
| | Meeting Room | M | **C** | **New**: pick at least 2 of the 7 board members, set a topic, and the answer streams in. Uses `/api/meeting/start`. |
| | CEO advisor, Sales manager, Startup builder | M | P | **New**: chat presets. The web's dedicated boards and pipelines are not ported. |
| | Business Doctor | M | **C** | **New**: question in, streamed diagnosis out. Uses `/api/business-doctor`. |
| CRM / leads / accounting | CRM contacts, deals, activity | C | C | |
| | Accounting / invoices | C | C | `InvoiceManager` |
| | AI call center | P | P | Calls and appointments only. |
| | Lead generation (forms, connectors, report) | M | M | Not built. |
| Social / content / images / video | Image Studio, gallery | C | C | |
| | Video generation | C | C | |
| | Music | C | C | |
| | Character Studio | M | M | |
| | Video Factory | M | M | Large multi-scene editor. Not built. |
| | Social Studio, InstaGrow | M | M | Not built. The routes are `/api/social/*`. |
| Voice | Voice Studio | C | C | `VoiceStudioPanel` |
| Property / real estate | Listings / property manager | C | C | `PropertyManager` |
| | Rentals | P | P | Inside the Business workspace |
| Trade | Paper trading | M (not even listed) | **P** | **New**: added to the catalog. Covers the market list by interval, the user's trade tier, a buy/sell plan with a reward-to-risk check, and the "time machine" simulation (`/api/trade/market`, `/me`, `/simulate`). Not built: charts, signals, news, research, journal, and the Pro checkout. Access is still gated by `TRADE_ACCESS`; a 404 shows "not enabled for your account". |
| | Market analysis, dropshipping, business ideas | M | P | **New**: chat presets |
| SEO | Page SEO audit | M | **P** | **New**: URL in, then a score and grouped pass/warn/fail checks (`/api/seo/analyze-url`). Not built: the agent pipeline, site audits, AI improve, and SEO Intelligence. |
| Education | Student workspace (courses, quizzes, planner, groups, OCR, AI) | C | C | |
| | Academy (`/learn`: courses, lessons, certificates) | M | M | Not built |
| | Math solver | M | P | **New**: chat preset |
| Fitness | AIFekr FIT (workouts, coach, journal, health steps) | C | C | |
| | Diet plan | M | P | **New**: chat preset |
| Websites | Website Designer | M | **P** | **New**: brief in, the site is generated and saved, and "My sites" is listed (`/api/website-designer/generate`, `/list`). Preview and publish stay on the web. |
| Billing | Plans, credits, wallet, store purchases | P | P | `StorePurchases` and `AccountPanel`. Store-billing rules (R1) still apply. |
| | Referral | C | C | `InvitePanel` |
| Account | Notifications and push | C | C | |
| | Settings, profile, device sessions, device lock | C | C | |
| Other | Play / challenges, industry packs | M | M | Not built |

**Count.** The catalog has 47 modules: the 46 it had before plus Trade.
- 17 had a native target before. 37 have one now.
- 5 got new native screens: Trade, SEO, Business Doctor, Meeting Room and Website Designer.
- 15 got chat presets.
- 10 are still web-only: Agents, Lead gen, Social, InstaGrow, SEO Intelligence, Video Factory, Character Studio, Academy, Play and Industry packs.

## 4. What I built (files)
- `mobile/src/components/ModuleTools.tsx`: native Trade, SEO, Business Doctor, Meeting Room and Website Designer screens.
  - They use theme v2 kit components (`AppText`, `Card`, `Chip`, `Button`, `Banner`, `Field`) and RTL-aware text.
  - All copy is in fa, en and tr.
- `mobile/src/streamTool.ts`: SSE streaming for the tool routes, using the same parser as chat. It supports a stop button.
- `mobile/src/trade.ts`: a pure reward-to-risk check, so tests can load it without React Native.
- `mobile/src/modules.ts`:
  - New `trade` entry.
  - New `tool:*` and `preset` native targets.
  - `presetPrompts` in fa, en and tr for 15 modules.
- `mobile/src/components/Workspace.tsx`: routes the new targets. Tools open inside the Studio tab with a back button. Presets open chat with the prompt pre-filled, not sent.
- `mobile/tests/moduleTools.test.ts`: 6 tests.
- `mobile/tests/modules.test.ts`: ignores the new `complete-phone` dashboard page, which is an onboarding step and not a feature.

## 5. Verified
- `tsc --noEmit` in `mobile/`: clean.
- `eslint src tests`: 0 problems.
- `vitest`: **130 passed, 21 files.**
- `expo export --platform android`: succeeded, Hermes bundle 4.8 MB. This is a JavaScript bundle, **not** an APK.

## 6. Not verified / blocked
- **No emulator or simulator run, and no screenshots.**
  - This machine has no Android SDK or emulator, and Windows cannot run an iOS simulator.
  - Signing in would also need a synthetic test account on a local or staging backend. The only reachable backend is production, and I did not use real credentials.
  - Needed: an Android SDK and AVD install (about 5 GB; 23 GB is free), plus a staging or local backend with a seeded test user.
- None of the new screens has been seen on screen. RTL layout of the new screens has not been checked visually.
- The real Trade, SEO, Doctor, Meeting and Website responses have not been exercised against a live server. The response schemas were written from the route source.
- Since the main merge, I have not re-run the backend tests. No backend files changed in this pass.

## 7. Remaining work to reach full parity
Largest first:
1. Video Factory
2. Social Studio and InstaGrow
3. Agents and automations
4. Lead gen
5. Academy (`/learn`)
6. SEO Intelligence and site audits
7. Trade charts, signals, journal and Pro checkout
8. Play
9. Character Studio
10. Industry packs
11. Live realtime (PCM)
12. Dedicated UIs in place of the chat presets for CEO, Sales and Startup
