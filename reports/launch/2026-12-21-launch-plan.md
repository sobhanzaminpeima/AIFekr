# AIFekr launch plan — Parts 1–18, grouped by priority

Date: 2026-12-21. Branch `fix/onboarding-and-crm-bugs` in both repos:
- backend: `aifekr-onboarding-20261221`, cut from the live `0b8e0f50` (comment-to-DM fix included)
- UI: `aifekr-ui-onboarding-20261221`, cut from `29fee8b`

Nothing is pushed or deployed. Every item is one commit, and each is checked with typecheck, lint and tests.

## Already done (Part 1, items 1–11, local commits)

| # | Fix | Where | Commit |
|---|---|---|---|
| 1, 2, 4 | Pipeline value grouped per currency. Won/lost header counts come from the same stages as the columns. Analytics and deal amounts show their currency. | UI `components/live-crm.tsx`, `lib/crm.ts` (`currencyTotals`) | UI `8aa0359` |
| 3 | An invoice made from a deal takes the deal's currency (the form always sent IRT). Test added. | `src/app/api/crm/invoices/route.ts` | BE `34c940f4` |
| 5 | Business Doctor reports get a real title (business name → question → first heading). Old "نامشخص" rows get a title when shown. | `src/lib/businessDoctor/title.ts` + route | BE `659b74ed` |
| 6 | One central label table for plan and credit codes, used in the wallet, the ledger, Settings and the menu. | UI `lib/labels.ts` | UI `cfc49e3` |
| 7 | A voice charge and its refund are shown as one net line ("ساخت صدا −۵۰"). Display only; the ledger is unchanged. | BE `src/lib/billing/ledgerView.ts` + `/api/user/credit-ledger` | BE `024cce7e` |
| 8 | Lead-gen channel names in Persian. | UI `components/live-leads.tsx` | UI `a023cba` |
| 9 | Contact status in Persian. | UI `live-crm.tsx` | UI `d41060a` |
| 10 | Automation rules: Persian names, no `re.*` codes. | UI `automation-overview.tsx` | UI `d40998f` |
| 11 | Meeting sessions are saved under their topic; old rows lose the "Meeting:" prefix. | BE `meeting/start/route.ts` | BE `159050ff` |

**Not changed:** existing wrong records in production, such as INV-2026-0007, stay as they are. Correcting them is a production DB write and needs your approval.

## P0 — blocks money or trust

1. **Tracked links to localhost (Part 7).** The code builds the link from `NEXT_PUBLIC_APP_URL || "https://aifekr.com"`. The DM showed `localhost:3070`, so the production env sets that variable to localhost. Fix:
   - One `publicBaseUrl()` helper. In production it rejects localhost, private and empty values, logs to Server errors, and falls back to `https://aifekr.com`.
   - Every absolute-URL builder uses it: emails, invoices, share links, payment callbacks, webhooks.
   - Test: the tracked link starts with `https://aifekr.com`.
   - Owner step: correct the server env value. I can do that only with your approval, because it changes production config.
2. **Trade stale data (Parts 1.13, 9, 17).**
   - Every price, chart and signal shows "آخرین به‌روزرسانی: …".
   - Data older than 15 minutes (crypto/forex) or older than the last close (stocks) shows "داده قدیمی است". Signals and the buy/sell CTAs are disabled.
   - A forex weekend shows "بازار بسته است".
   - A provider error shows "اطلاعات قیمت در دسترس نیست" instead of old numbers.
   - "زنده" appears only on fresh data.
   - One disclaimer per page.
   - Test with an error response and with an old timestamp.
3. **Wallet and credits (Part 14):**
   - Finish the code→label map, including `live.realtime`, `video_factory`, `starter` and the settlement codes, and use it on admin pages too.
   - Fix the double minus sign. Hide "−۰" settlement lines.
   - Explain the three balances: one main balance, with a tooltip for the others.
   - Rename "خریدهای کردیت" vs "مصرف" so they don't read as a contradiction.
   - Show "بدون انقضا" for lifetime and admin accounts instead of 1477.
   - Name the three wallets and link them from one place.
   - Low-balance warning at 20%, an out-of-credits screen, receipt per purchase, refund-policy link.
4. **Chat provider health (Parts 5.7, 18).**
   - Admin card: each provider's last error, plus a "disable provider" toggle.
   - The router stops using a provider that returned 401/403 until an admin re-enables it.
   - 429/503 errors fall back to another model.
   - Users never see raw provider errors.
   - No key changes by me.
5. **SUPER_ADMIN bypasses all plan gates (Part 5.1).**
6. **/voice one-click page (Parts 2, 12):**
   - A text box, 3–4 voices and a "بساز" button, with the cost shown first.
   - Play and download afterwards.
   - Links to "حالت حرفه‌ای".
   - Uses the existing engine and charging.
   - Plus a redirect map (`/studio`, `/wallet`, `/pricing`, `/credits`) and a 404 page that knows the user is signed in.
7. **Error messages (Part 10):** out-of-credits and model-failure errors become plain Persian with a next step. No raw codes or HTTP statuses.
8. **Gaming Shorts banner (Parts 5.9, 11, 17):**
   - Hidden while orders are closed, and shown only to the content door.
   - The "GTA VI" / Rockstar mentions come out of the marketing copy; the disclaimer stays.
9. **Instagram token (Part 17):** automatic long-lived token refresh, and a warning banner 7 days before expiry.
10. **Pricing page (Parts 4, 15) — display only:**
   - Default tabs: صدا و کردیت and بیزنس, with the rest under "بیشتر".
   - Price per outcome ("هر صدای ۳۰ ثانیه‌ای ≈ …").
   - One badge rule shared by /pricing and /credits, and one "پیشنهاد ما" pack.
   - Trust block and FAQ.
   - Video Factory: the tool separated from the done-for-you service, with clearer buttons.

### Added from "بررسی کامل AIFekr و برنامهٔ جذب مشتری" (2026-12-20)

11. **Video Factory:** packs are not sold as self-serve while the video API isn't connected; only "سفارش با تیم" is shown. Display change only; prices and packs stay as they are.
12. **Phone receptionist (voice agent):** shows "به‌زودی" until the admin finishes the phone setup, instead of the internal message "زیرساخت تلفن هنوز توسط مدیر کامل نشده".
13. **Business quick start:** connect Instagram → one comment keyword → on. This is the first action of the business door (Part 3).
14. **The two fitness pages (/fit and /fitness):** one entry point; the other route redirects to it. No page is deleted.
15. **First voice free:** depends on the trial credits under "Needs your decision" below.

Not code, so not in this plan: Instagram bio and highlights, the Reels list, and the sales messages. I can write the Reels scripts and sales messages as text. Sending the messages and closing deals is yours.

## P1 — confusing or broken UX

11. **Entry doors (Parts 3, 8, 10, 11):**
    - `/home` becomes the default after login, instead of `/chat`.
    - "برای چه آمدی؟" asked at signup and for existing users with no choice saved. Saved on the profile and editable in Settings.
    - Menus and the module picker show that door's tools first, with everything else under "همهٔ ابزارها".
    - The business door gets the most visibility.
    - "First result in 30 seconds": a voice sample for content, a demo contact and deal for business.
12. **CRM real-estate tabs only for real-estate businesses (Part 3.3).** Accounting asks the business type on first use; non-real-estate defaults to income, expenses and profit (Parts 3.4, 17).
13. **Chat:** "خودکار (هوشمند)" is the default, and the model list sits behind "انتخاب مدل پیشرفته", grouped by provider. Vendor jargon (Coarena, Direct, free tier) comes out (Parts 3.5, 11).
14. **One "مشاور کسب‌وکار" entry** with three modes: Business Doctor, Meeting room, CEO (Part 3.6).
15. **Trade, Fitness and real estate** leave the main menu and the pricing tabs. Their direct links keep working (Part 3.7).
16. **Test/demo flag on CRM records** with a "hide test data" filter. Nothing is deleted (Parts 5.6, 17).
17. **Admin pages:**
    - Persian plan names in the plan distribution chart and the users list.
    - Account type kept in sync with the plan, or the difference explained (Parts 5.2, 5.3).
18. **Social:**
    - The send report shows Jalali date and local time.
    - The health card shows "ناموفق" and links to the failing run.
    - Comment-to-DM is already fixed in `0b8e0f50` (Parts 5.4, 5.5).
19. **Notifications:** "mark all read" and grouping by type (Part 11).
20. **Referral (Part 16):**
    - In the main menu and the wallet.
    - Full share link, copy button and share buttons.
    - Text explaining both sides; minimum withdrawal, payout method and processing time.
    - Clicks, signups and purchases; pending vs confirmed earnings.
    - Self-referral and same-device guard.
21. **Remaining Part 1 items:**
    - 12: SEO message matches the real site state.
    - 14: Fit disclaimer shown once.
    - Fit's two coaches told apart, and no sign-in buttons on a signed-in page.
    - SEO jargon gets a plain explanation and a "how to fix" line.
22. **Empty states:** Academy and student plan path (Part 17).
23. **Floating compass button:** never covers inputs or the bottom nav (Part 11).

## P2 — polish

24. **Form layout (Part 6):**
    - One shared form-row component, same label line and height, RTL resize side, no truncated selects, lighter placeholders.
    - Every listed form checked at 375, 768 and 1280, with before/after screenshots.
25. **Sticky category tabs** in the module picker on narrow screens (Part 5.8).
26. **Loading:** skeletons and a retry button on /pricing, /settings and /credits. The 5 slowest pages measured, cheap fixes only (Part 13).
27. **/create:** one home per tool (Part 12). Language fallback check for fa/en/de/tr (Part 11).
28. **Logged-out landing (Part 18):**
    - Hero, three doors, voice sample and pricing teaser.
    - Proof points from real numbers only.
    - Core Web Vitals report.

## Needs your decision or your own action (I won't do these on my own)

- **Billing changes:** free trial credits at signup, a cheaper starter pack, bigger discounts and international card payment all change billing and credit rules.
  - What I'll do: design them and build them switched off. They go live only with your approval and the prices you choose.
- **Production data:** test records and wrong invoices. I'll add the flag and the filter only; changing existing rows needs your approval.
- **Secrets and accounts:**
  - Rotating the admin password and replacing the DeepSeek key: you do these.
  - The server's `NEXT_PUBLIC_APP_URL` value: I'll fix it only with your approval.
- **Legal pages:** privacy, terms, refund and data deletion. I can build the pages and the footer links, but the legal text must come from you or your lawyer. I won't write binding terms.
- **Sentry, uptime and backup tests, payment end-to-end tests, Meta review screencasts:** these need accounts, real payments or your screen.
  - Sentry needs an account and a key.
  - Payment end-to-end tests use real gateways, which means real money.
- **One conflict:** Part 3 asks for 3 doors (محتوا / کسب‌وکار / دانشجو), but Part 10 asks for 4 goal cards, adding «ملک بفروشم». My suggestion: 3 doors at signup, and on the first page 4 goal cards. Real estate becomes the fourth card there, and it appears only for real-estate businesses or as a sub-path of the business door.

## Order of work, after your approval

P0 in the order listed (1→10), then P1 (11→23), then P2. After each group you get the commit list, screenshots, tests added, what couldn't be done, and the commands to run it locally.
