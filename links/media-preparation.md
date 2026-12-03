# AVTO A1 V14 — original media preparation (no paid tools required)

Current slots: hero, retail, wholesale. All data-cinematic-src attributes in index.html are empty intentionally. No asset request occurs in production until a real approved file is configured. Do not use a random remote video, copied Porsche footage or fake product footage.

Record on iPhone 17 Pro Max or another available camera:
- Hero: one actual clean metal spare part, dark neutral background, slow stable sideways movement, landscape framing with central subject. 5–8 seconds.
- Retail: close-up of actual part and packaging, distinct from hero. 5–8 seconds.
- Wholesale: original stock/boxes or shelves, no customers, prices or confidential paperwork. 5–8 seconds.
- Avoid flash/strobe, rapid zoom, camera shake; record without copyrighted background music. Keep masters locally, not in the repo.

After review, encode H.264 MP4, yuv420p, 24–30fps, no audio, faststart; 720p desktop or lower for mobile after crop and quality review. Target hero <=1.5 MB mobile, hover <=1 MB each; actual size must be measured. Local free FFmpeg example (adjust crop for actual footage):
ffmpeg -i input.mov -an -vf "scale=1280:-2:force_original_aspect_ratio=decrease,fps=24" -c:v libx264 -pix_fmt yuv420p -crf 25 -movflags +faststart hero.mp4

Approved filenames: media/hero.mp4, media/retail.mp4, media/wholesale.mp4 under links/. Set corresponding data-cinematic-src only after file is committed and verified. V7 build copies only explicitly enabled slot-matched files, rejects symlinks, wrong slot paths, missing/oversized files and non-fast-start MP4 structure. Hard limits: hero 1,500,000 bytes; retail/wholesale 1,000,000 bytes each. Unreferenced files never enter the isolated deployment. Structural checks do not verify actual H.264 codec, frame rate, audio or image quality; check these before enabling. Use local poster assets with approved image composition in next visual stage. Test mobile video decoding and first-frame appearance on a real iPhone before enabling rollout. Static artwork remains until successful playback. For now actual original clips, mobile/desktop crops and codec measurements are missing. Browser checks cover delayed and cancelled first-frame callbacks and decode a one-second H.264 test pattern from the test server. The production build excludes this fixture. No new subscription or external hosting is required.

V14 controller: one active playback, visibility threshold 35%, mouse hover intent 160 ms, dark only, pause persisted, reduced motion / data saver / slow connection fallback where supported, hidden-tab and pagehide stop, no new scroll listeners or RAF. Touch hero may play when permitted; hover cards do not intercept touch. Hero pause control is separate from shop links. No catalog, auth, database or order changes.
