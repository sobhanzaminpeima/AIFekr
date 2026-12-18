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


---

# Pass 2 (2026-12-18): the 10 web-only modules, Trade gaps, Live real-time

## What I built
Every one of the 47 catalog modules now has a native target. A new test checks that no module is left web-only.

All of the new screens are in `mobile/src/components/ModuleScreens.tsx` and open from Explore or Studio with a back button. Each one calls the existing backend route with the mobile login token, so access, plan gates and credit charges stay on the server. All copy is in fa, en and tr, and the screens use the v2 theme kit.

| Module | Status now | What the app does natively | Still on the web |
|---|---|---|---|
| Agents & automation | P | Lists the general and industry agents you have access to (`/api/agents/workspace`) | Each agent's own workspace opens on the web |
| Lead generation | P | Shows the lead report (total, from forms, average score) and your forms with their public link. Creates a form (`/api/leadgen/forms`, `/report`) | The field editor, Meta/Google connectors, the submissions list |
| Social Media Studio | P | Content ideas and streamed post writing per platform (`/api/social/content-ideas`, `/generate`); credits are charged as on the web | Calendar, competitors, content projects |
| InstaGrow | P | Connection status, profile counts, recent posts with likes and comments (`/api/social/instagram/status`) | Connecting (Meta OAuth), publishing, inbox, campaigns |
| SEO Intelligence | P | Your sites with their last score, adding a site (`/api/seo/sites`), getting the ownership code (DNS TXT or file) and checking it (`/api/seo/intelligence/sites`) | Rankings, backlinks and the GSC data views |
| Video Factory | P | Lists projects with job status and credits spent. Creates a project with title, brief, ratio, length and a budget cap (`/api/video-factory/projects`); creating spends nothing | Scene review, rendering, assets |
| Character Studio | C | Pick a face photo, upload it (`/api/upload`), generate the character board (`/api/image/character-board`, same credit charge and face check), view the result | — |
| Academy | P | Course list with progress, course chapters, enrolling, reading a lesson, marking it complete (`/api/learn/courses/*`) | Lesson quizzes, the final assessment, the certificate PDF (the verification code is shown) |
| Play | P | Points and streak, game list, weekly/monthly/all leaderboard (`/api/play`, `/leaderboard`) | The games themselves run in the browser |
| Industry packs | P | Current pack and business-subscription status (`/api/industry/status`) | Choosing and buying a pack (payment rules) |

### Trade gaps (in `ModuleTools.tsx`)
- **Chart:** candlestick chart of the last 60 bars for the chosen symbol and interval, from `/api/trade/market?symbol=`.
- **Signals:** best signal plus the others, with the historical hit rate. Free users see entry, stop and target hidden and a count of locked signals, exactly as the server returns it.
- **News:** headlines per symbol. Only `https` links open.
- **Journal:** recent positions, and "log this plan to the journal" (`PUT /api/trade/journal`). The server allows this only on Trade Pro; free users get a clear message.
- **Pro:** for free users, a card with the price and days from `/api/trade/me`, and a button to the web plans page. There is no in-app payment, the same pattern as Profile's "Buy credits and plans" button.

### Live real-time: blocked, not built
The backend contract exists: start with `/api/live/realtime`, send microphone audio to `/realtime/audio` as raw 24 kHz mono 16-bit PCM chunks, and receive base64 PCM back over SSE from `/realtime/events`.

The app can't do this yet:
- expo-audio cannot stream microphone PCM chunks or play a PCM stream.
- That needs a new native audio module, which means a new dependency and a native (EAS) build.
- It needs testing on a real device.
- Each real-time call is a paid call.

I did not add an unverified native dependency. Turn-based Live still works.

## Verified (pass 2)
- `tsc --noEmit`: no errors.
- ESLint: exit code 0.
- vitest: **131 passed**, 21 files. This includes the new "no web-only modules left" test.
- `expo export --platform android` succeeded. That is a JavaScript bundle, not an APK.

## Not verified (pass 2)
- **Still no emulator or simulator run and no screenshots**, for the reasons in section 6.
- Request and response shapes were written from the backend route source and have not been called against a live server. Three I am least sure of:
  - Lead form creation with only a title, which relies on the server's default fields.
  - The Instagram `posts` shape.
  - The Play overview fields (`games`, `profile`).
- Three routes may refuse the mobile app (they would show an error, not misbehave):
  - Play profile POST checks the request origin. I did not use it.
  - Character board needs `/api/upload` to accept the mobile login token. It uses `requireAuth`, but this has not been tested.
  - Trade is still gated by `TRADE_ACCESS` on the server.

## Remaining to reach full parity
1. Live real-time: needs a native PCM module and a device.
2. In-app work that still opens the web:
   - Video Factory: scene review and rendering.
   - Social: calendar and competitors.
   - InstaGrow: connecting and publishing.
   - SEO Intelligence: rankings and backlinks.
   - Lead gen: field editor and connectors.
   - Academy: quizzes and the final assessment.
3. Dedicated screens in place of the chat presets.
4. A device run with screenshots of every main screen.

---

# Pass 3 (2026-12-18): contract check against a local staging backend

**Setup (nothing on the production server):**
- A local copy of the latest main backend (worktree `aifekr-sms-manage-20261216`) runs on `localhost:3100`.
- It uses a new empty SQLite database built from the 172 migrations. It has no SMS, payment or AI keys, so nothing paid or real can run.
- Two synthetic accounts were seeded:
  - a BASIC user, used for Lead gen, Play and Trade;
  - a STUDENT user, used for the Academy.
- Their credentials are in `mobile/.env.staging.local`, which is gitignored. It also sets `EXPO_PUBLIC_API_URL=http://10.0.2.2:3100`, the Android emulator's address for the PC.

**Result of calling each screen's routes with a Bearer session:** mobile login works. 25 requests returned the shapes the screens expect:
- Agents
- Lead gen (form create, list, report)
- Social ideas
- InstaGrow status
- SEO sites (add, list)
- Video Factory (create, list)
- Academy list
- Play overview and leaderboard
- Industry status
- Trade (me, market, candles, signals, journal, news)
- Character Studio's photo upload (`{url}`)
- Notifications and profile

**Findings and fixes:**
- Trade returns 404 for everyone unless the server has `TRADE_MODULE_ENABLED=1` and `TRADE_ACCESS`. That is the intended gate.
- Play returns 503 until the `aifekrPlay` site setting is ENABLED. The app already showed a "not enabled" message.
- Lead gen needs a paid plan, and the Academy needs a student account with a student plan. The app now shows the server's own 403 message (e.g. "a student package is required") instead of a generic one.
- With no market-data key the market list and candles come back empty. The chart now says "Market data is not available yet" instead of staying blank.

**Not verified:**
- The Academy course, lesson and enrol shapes: the empty staging DB has no courses.
- Character board generation, because it calls a paid image provider. Only the upload was tested.
- Instagram posts with real data, and Trade signals with real data.
- No screenshots yet. This machine has no Android emulator.
