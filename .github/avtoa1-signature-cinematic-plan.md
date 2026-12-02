# AVTO A1 Signature Cinematic — master plan

## Product intent and non-negotiables
Reference: Porsche-style cinematic composition, changing section palettes, desktop hover previews, restrained copy. Independent AVTO A1 identity; never reuse Porsche proprietary footage, logos or typography. The approved V12 light theme is a visual fallback; begin in dark theme, keep its toggle and language preferences. Do not modify the Telegram Mini App root, database rules, auth, checkout or existing bot destinations. Keep UZ/RU parity and keyboard/touch access. No paid service or third-party tracking without approval.

## Stage gates (estimated scope weights, not measured progress)
| Stage | Share | Acceptance |
| --- | ---: | --- |
| V13 design foundations | 12% | Separate dark tokens, flat graphite surfaces, restrained accent, no dark pointer-driven tilt, light round trip invariant |
| V14 cinematic hero and media lifecycle | 18% | Original approved poster and clip, one active video globally, static fallback, pause control, no compulsory wait |
| V15 scene sequence | 12% | Document-local dark/light/photographic section surfaces, no fixed background/scroll interpolation, no clipping or readability regressions |
| V16 interactive shop cards | 12% | Poster-to-video only on intentional fine-pointer hover; keyboard and touch navigation independent; arrow/CTA transition only |
| V17 categories | 12% | Actual catalog-driven categories, correct routing, distinct original imagery; no invented assortment |
| V18 navigation and island | 8% | Compact navigation, focus and escape, no duplicate primary action, safe-area and orientation tests |
| V19 catalog and assistant | 16% | Sanitized read-only catalog projection, correct inventory/price, product routing only after verified bot contract; multilingual search and safe authenticated assistance |
| V20 audit and launch | 10% | Full regression, real iPhone Safari, accessibility, budgets, SEO, deployment and rollback |

## Visual storyboard
1. Hero: full-width cinematic close-up of original metallic spare part, one headline and one primary CTA. A quiet static poster is the baseline. No caption clutter.
2. Shops: two independent retail/wholesale image-led links, distinct footage (actual parts / actual inventory). No nested interactive controls; separate media play/pause control outside links.
3. Categories: actual catalog families, cards with visible name and short arrow; dark and light neutral scene blocks.
4. Live catalog: product image, name, verified price/stock, compact filters; additional details progressively disclosed.
5. Visit: real shop footage/photo, address, contact and maps; short footer.

## Media acquisition and budget
Use only owned or licensed material. Record original clips of actual parts with the iPhone, stable camera, clean backdrop, no customer faces or confidential documents. Landscape hero with mobile-safe center framing; alternate portrait crops if needed. For each scene record 5–8 seconds; preserve original masters outside GitHub. Deliver locally hosted MP4 H.264/yuv420p without audio, fast-start, optional WebM if testing justifies it. Target hero poster <=250 KB, mobile clip <=1.5 MB, desktop <=3 MB, hover clip <=1 MB; 24–30 fps footage; these are targets, not guarantees. Do not load original 4K masters. Provide width/height or aspect-ratio; compress and validate content, file sizes and mime types. Store approved asset manifest with ownership, scene ID, file names, bytes, crops and fallback. No remote stock hotlink or fabricated "live video." No source means poster only.

## Runtime and accessibility
One shared media owner; hero can play only when visible, tab active, consent/preference permits motion and no constrained connection detected where supported. Desktop card preview only after brief deliberate hover; leave cancels pending playback. Touch: no hover emulation and no hijacked tap; optional one visible preview with explicit play/pause. Pause others before playing new owner; handle play rejection, stale asynchronous completion, decode/network errors, source changes and visibility. Use muted, playsinline, preload=none and poster, defer src assignment until eligible. On reduced motion, data saver, hidden tab or user pause: stop and do not start automatically. On iOS autoplay rejection remain static. Do not depend on unsupported Network Information API. Do not run a scroll handler or per-frame geometry/render work. Section backgrounds are document-local CSS colors, not viewport-fixed composited video. Use IntersectionObserver only for media eligibility, not continuous parallax. Never animate filter/blur or whole-page opacity; intentional control transitions primarily transform/opacity, 120–240 ms. Maintain contrast >=4.5:1 normal text and >=3:1 large text and meaningful non-text controls. Focus visible, 44px touch targets, no keyboard trap, responsive at 320, 390, 430, 768, 1440 px. Pause/stop background motion available, no compulsory intro, no flashing. 

## Verification and release gates
- Existing Chromium/WebKit suites and full PR Tekshiruv must be green. Retain all unchanged behavior and explicitly replace outdated visual assertions when intentional.
- Media suite: no network download before eligibility, one owner, hover leave, rapid switching, hidden tab, reduced motion, save-data simulation, failed autoplay, missing media, mobile touch navigation, language/theme toggles, keyboard focus and pause persistence.
- Visual comparisons: 320/390/430 width dark UZ/RU, 1440 desktop mouse, V12 light; test real iPhone Safari flings, toolbar collapse, orientation, memory/heat, and weak cellular network.
- Goals: p75 LCP <=2.5s, INP <=200ms, CLS <=0.1, target 60fps scroll on test phone; report actual measurements and conditions, not marketing promises. No long tasks attributable to decorative scroll; no playback while hidden.
- Keep changes confined to /links and relevant tests/docs. Review branch, merge only green latest checks, verify deployment and public URL with cache version. Rollback via reverting the specific PR; don't migrate custom domain on the root Mini App Pages deployment.

## Current status
V13 is a foundation, not finished cinematic redesign: original media, new hero composition, hover video controller, categories, assistant and measured device performance remain open. Existing light layout and all endpoints retained. 


## User-approved scope update — 2026-12-02
The public /links landing is permanently dark by default, including before JavaScript and when legacy local storage says light. Remove the theme switch and pointer-driven 3D tilt. Keep UZ/RU, native scroll, the contrasting scene sequence (including silver scene inside the dark experience), existing bot destinations and unrelated Mini App themes. V13–V15 merged; V15 media slots still require approved original video. No changes to auth, database rules, checkout or existing user identities in this design PR.

## Final identity stage — after visual and catalog release
User requested one customer account across public website and AVTO A1 Telegram Mini App/bot, with Google sign-in first, verified email inside Telegram, then phone OTP via Eskiz later. This is a design requirement, not a claim that these services are configured.
1. Audit actual Firebase/Worker/Telegram identity models, retail vs wholesale access rules and existing user records first. Choose a canonical immutable account ID based on that audit. Store provider identities in unique, server-controlled mappings; do not key accounts by mutable email or phone.
2. Website: Google OAuth/OIDC sign-in using approved provider configuration, authorized origin/domain, server verification of token issuer/audience/expiry and stable subject, verified email. Offer public browsing without mandatory signup. No Google passwords collected by AVTO A1.
3. Telegram: authenticated Telegram session verified by server (signed initData or appropriate bot auth), one-use short-lived linking challenge to the website Google session. User must explicitly confirm both identities. A typed Gmail address alone does not prove ownership; do not automatically merge accounts by matching email. For existing collisions, require reauthentication/controlled resolution. Never trust client-supplied Telegram ID or email_verified.
4. Later Eskiz: server-held API credentials, E.164 normalization, short-lived OTP, resend cooldown, per-account/phone/IP rate limits, attempt limits, replay protection, explicit verification. No client secret or SMS code in logs. Review provider cost and user consent before activating.
5. Unified profile: link/unlink safely, protect last sign-in method, revoke sessions, maintain existing orders/history, explicit migration with dry run, backups, unique constraints and rollback. Preserve retail/wholesale entitlements; linking identities never grants admin or wholesale permissions. Scope to AVTO A1, not unrelated projects.
6. Verify tests for duplicate identity, wrong Telegram signature, expired/replayed challenges, concurrent links, account takeover, wrong OTP, rate limits, authorization, recovery and migration. Staging test accounts before production.
No provider setup, new paid subscription, fake sign-in UI or production data migration in this phase. Actual identity architecture and free-tier availability must be verified at implementation time.
