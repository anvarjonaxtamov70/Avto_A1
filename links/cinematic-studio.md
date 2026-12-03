# Cinematic Studio — V1

Original procedural spark plug, illustrative geometry, not a catalog SKU or scanned product.
Portrait: art above copy, CTA remains in first viewport. Landscape/desktop: side-by-side.
WebGL 1, local code, no dependency or textures; one frame per interaction/resize/visibility event, capped render buffer 1000 px, no persistent animation loop. Unsupported GPU/data saver: existing SVG fallback. Rotation button and horizontal drag; vertical scrolling remains native. No interaction required to open either shop. No text product search.
Next: evaluate actual real-device aesthetics, performance and original media. Real video slots remain disabled until owner-supplied footage, approved crop and isolated build support. This is an original model prototype, not a photograph or a finished visual design. 

## V2 — visual separation
The same procedural model now has four independently offset visual groups; the separation is illustrative and not a service/repair diagram. Finite 420 ms interaction, reversible from the current position, immediate reduced-motion transition. Compact two-icon controls; no auto-spin, new requests or scroll capture. CI checks nonblank GPU pixels, bounding box, reassembly and captures portrait/desktop screenshots if a real WebGL context is available. Original photographic material still pending.

## V3 — native scroll camera
Small eased axial turn of at most 0.78 radians as the hero leaves the viewport. Manual rotation and split state remain independent. Passive scroll events coalesce into one requested frame; unchanged poses and offscreen scenes do not draw. Reduced motion disables scroll rotation. No sticky pinning, scroll interception, external library or new assets. Browser tests cover actual changed pixels, reverse/restore, offscreen idle and reduced motion. Physical device smoothness still requires measurement.

## V4 — shop editorial cards and contextual island
Retain owned illustrative SVGs (not photos), neutralize blue strokes, simplify card layout and use one wide action with stable hover geometry. The compact island now marks the visible local section via an IntersectionObserver band; no extra scroll handler or polling, same keyboard order and reduced-motion behavior. Portrait shop cards stack; desktop keeps two large panels. Original shop footage still required for video cards.

## V5 — graphite continuity and material lighting
All scenes use dark neutral surfaces with distinct levels of contrast. The shop focus outline remains visible on dark. A restrained, one-shot heading entrance is an optional enhancement; reduced motion and unsupported observers retain full content. The procedural shader separates broad fill, narrow metal highlights and ceramic shading with tone compression. Rotor slots are combined into one equivalent rounded vector path and superseded styling removed. Pixel tests verify tonal range, not photorealism; real visual review and approved photography remain pending.

## V6 — responsive touch and finite rotation
Tap rotation now eases over 280 ms and coalesces rapid taps toward the intended final orientation; horizontal drag cancels the turn, vertical scrolling stays native, reduced motion settles immediately. Full-width mobile CTA and restrained control press feedback. Context loss restores static artwork and moves keyboard focus to the shop CTA if needed. Synthetic touch direction, visible pixel change and simulated GPU loss are covered; actual iPhone touch/thermal performance remains unmeasured.

## V7 — approved media release pipeline
Three existing slots remain empty until original owner-approved footage is available. Build allows only matching local MP4 filenames, verifies byte limits and basic fast-start box structure, rejects symlinks, and copies exactly referenced files. Regression fixtures test missing, invalid, oversized and unapproved assets; they do not imply real decoding. Public release audit also checks live studio.js and rejects media source code and unapproved paths. No new runtime dependency or first-load asset cost.

## V8 — strict deployed release identity
Optional `node deploy/avtoa1-web/audit.cjs --verify-release` runs the existing public audit, then compares SHA-256 of the HTML and eight versioned CSS/JS assets on both official and fallback origins with the checked-out source. Run against the exact deployed revision after deployment. A mismatch may indicate stale deployment, cache or intentional edge HTML transformation; inspect before treating it as a security incident. Default audit remains unchanged. No client bytes, dependencies, media or Mini App changes. Fixture tests cover missing/duplicate versioned references and stale bytes; live parity still needs execution.

## V9 — one-click production release gate
Expose the strict audit through the existing manual GitHub Actions workflow (enabled by default), retain the optional basic audit. Compare explicitly approved video bytes and MP4 response type when footage exists, reject unversioned duplicate references, and cap live request concurrency at four. Fixtures cover the release plan with empty and enabled slots. No public runtime, design, dependencies or Mini App changes. Production workflow and actual media decoding still require verification.

## V10 — landing only
Owner requested complete removal of the product selection section. Remove the live catalog DOM, modal, filters, dedicated public script/styles and piston scene. Retarget the compact store shortcut and menu to the existing shop section; retain both Telegram shop URLs, contact, maps, 3D, language and media slots. Keep read-only catalog diagnostics isolated under .github (not part of either website deployment). Build and audit reject legacy catalog assets and browser tests cover no catalog network requests. CI and real deployment pending.

## V11 — navigation and GPU lifecycle
Resolve active island section from current viewport geometry, discard obsolete observer callbacks after resize/pagehide, and reattach on pageshow. Pause pending GPU frames and settle finite poses on pagehide, hidden tab, offscreen and video playback; redraw on resume and use static artwork when data saver becomes active. Remove lifecycle listeners on GPU fallback. Added reverse-scroll/resize and synthetic page lifecycle browser regressions. No polling, added dependencies, catalog, bot or Mini App changes. Physical iPhone BFCache, battery and live release remain unverified.

## V12 — resilient cinematic media handoff
Guard the media owner with an explicit page suspension state so observer/policy callbacks cannot restart playback after pagehide. Refresh actual slot visibility on pageshow. Restore artwork on waiting/stalled/emptied and show video on playing only for the current eligible owner. Transfer keyboard focus from disappearing video/3D controls to a visible control. Mocked lifecycle regressions cover suspension, decoder stalls and focus recovery. No media assets, client dependencies, catalog, bot or Mini App changes. Real decoding and physical iPhone testing remain pending.

## V13 — compact landscape composition
Use a two-column hero for short landscape viewports from 520px wide, including phones below the portrait width breakpoint. Keep the main CTA in the first viewport, preserve normal portrait composition and add safe-area padding to content/header/footer in landscape. Draw focus outlines inside clipped shop cards. Browser regressions cover 568×320, 667×375, 844×390 and 932×430 in both locales, then portrait restoration. No new assets, dependencies or Mini App changes. Physical iPhone safe-area and live visual review remain pending.

## V14 — production release gate
Extend strict byte verification to both public icons and validate MIME for HTML, CSS, JS, PNG and enabled MP4. Bound decoded responses to expected local length and aggregate failed checks in groups of four. Check removed/private paths on both origins. Mocked response fixtures cover wrong MIME, short/oversized/stale bodies and bounded concurrency. No client assets changed; real production audit and device review remain required.

## V15 — isolated content security enforcement
Enforce a default-deny CSP on the isolated Cloudflare landing after removal of public product fetching. Allow local assets and narrowly listed optional analytics origins; no inline executable scripts or arbitrary external scripts. Browser test server applies the real header to normal and mocked-media/analytics documents. Regression tests cover normal navigation, blocked injection, and weakened/duplicate policy detection. No changes to bot, Mini App, client visuals or analytics activation. Real Cloudflare response and optional analytics collection remain unverified.

## V16 — automatic production release verification
Trigger the existing read-only production audit for relevant main pushes. Verify the exact checked-out revision, cancel superseded audits, allow three bounded attempts for independent Cloudflare deployment, and report success/failure with the expected SHA. Preserve manual strict/basic modes. No runtime, deployment permissions, secrets, paid runner, bot or Mini App changes. Actual live verification must be confirmed from the workflow result after merge; physical-device review and original media remain separate.

## V17 — first-paint and introduction sequencing
Device checklist left the opening/brand introduction unconfirmed. Prevent restoration/programmatic scroll from dismissing the intro; retain immediate user-input dismissal, visibility/reduced-motion handling and timeout. Handle animation cancellation. Defer WebGL context/shader/mesh setup until the intro is hidden, then schedule on the next frame; SVG artwork and shop links remain usable. Regressions observe intro survival on synthetic scroll and require a real WebGL initialization attempt after intro before GPU tests branch to fallback. No visual redesign or Mini App changes. This addresses code-level startup risks, not a confirmed reproduction of the physical-device symptom; retest on iPhone after deployment.

### V17 CI correction
WebKit run 47065985821 exposed a startup race in the static scroll baseline: the SVG opacity changed from .95 to 0 as deferred WebGL drew its first frame. Chromium passed. Expose explicit pending/ready/fallback renderer states and wait for the actual first frame or fallback before capturing the baseline; preserve all opacity/transform assertions and assert state stability on scroll. GPU loss and blocked-GPU tests also verify fallback state. No arbitrary sleep or skipped WebKit checks.

## V18 — AVTO A1 MOTION / visual rebuild
Owner rejected the static iPhone experience even though technical CI was green. Replace the one-time 8px heading entrance with native, reversible scroll-film: independent artwork, halo, copy, heading and shop layers update from viewport progress in a single requested animation frame, with zero idle polling. SVG fallback has perspective motion even without WebGL; retry a cheaper WebGL context once. Rework the intro into an opacity transition, add original technical lighting/ring composition, distinct retail/wholesale lighting, richer compact island glass. Preserve scene geometry, links, reduced motion, CSP, bilingual navigation and landing-only scope. New GPU-blocked mobile regression explicitly requires visible transform changes, exact reverse-scroll restoration, lifecycle suspension and no idle updates. Real iPhone visual review and original footage remain pending; no claim of production quality from CI alone.

## V19 — engineering film / reversible exploded assembly
Replace the single flat fallback icon with four independently drawn, shaded SVG components (terminal, ceramic insulator, threaded shell, tip). Scroll moves each along the model axis while revealing an alignment guide, and the real WebGL model also separates with scroll without overriding the manual split control. Add short bilingual chapter labels, subtle animated section seams and a bounded SVG-to-WebGL crossfade. Preserve existing scene layout, native scrolling, reduced motion, strict CSP and links. Extend blocked-GPU tests to require all four component transforms to change and reverse. Original illustrative geometry, not a real product photo or original footage. CI and physical iPhone acceptance pending.

## V20 — integrated opening title and release evidence
Move brand introduction into hero artwork instead of covering the page; stagger title and object entry, keep CTA visible and interactive. Clean up the opening class on all dismissal paths. Strict audit logs public asset versions, cache metadata, expected size and SHA-256 on mismatches without relaxing byte equality. CI and production pending. A Cloudflare dashboard build-log review is still required if live versions lag.
