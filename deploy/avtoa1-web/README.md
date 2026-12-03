# Isolated AVTO A1 website deployment

Use a new Worker named avtoa1-web, not the existing bot Worker. This is static assets only; no main entrypoint, bindings, routes or credentials. GitHub main is the source. Keep Cloudflare Free and the old GitHub Pages Mini App deployment intact.

Cloudflare Workers Builds (repository root):
- Project name: avtoa1-web
- Build command: node deploy/avtoa1-web/build.cjs
- Deploy command: npx wrangler deploy --config deploy/avtoa1-web/wrangler.json
- Preview builds: off for the first release
- Root directory: repository root, default
- Production branch: main

Alternatively if the UI requires the configuration's directory as the project root, use deploy/avtoa1-web, build node build.cjs and deploy npx wrangler deploy --config wrangler.json.

Only the explicit public asset list is published, not internal documentation or any backend code. After deployment verify the generated workers.dev address, both Telegram shop links, artwork and all links. After the Cloudflare DNS zone is active, attach avtoa1.uz as a custom domain under this new Worker's Domains & Routes. Do not add a CNAME to the existing GitHub Pages repository. The owner confirmed the custom domain avtoa1.uz opens on 2026-12-02. Canonical metadata, social preview and sitemap now target https://avtoa1.uz/. The isolated build generates robots.txt at the domain root. Keep existing dashboard-managed custom domain and workers.dev fallback; do not specify a replacement routes list. Verify HTTPS, sitemap, robots and assets after every deployment. Submit sitemap via Google Search Console after ownership verification. Do not modify the existing Mini App origin.

## Release protection

The isolated build copies `_headers` into dist. Cloudflare applies response headers to static assets without a Worker script. The landing disallows framing and unused camera, microphone and location access; links to Telegram and maps still work. The isolated landing enforces a restrictive Content Security Policy: local code, styles, fonts and media; only explicitly listed Google Analytics origins for optional owner-enabled analytics. Inline scripts, arbitrary remote scripts, framing, workers, forms and plug-ins are denied. Analytics remains disabled without a real measurement ID and consent. Real GA collection and any dashboard-injected Cloudflare scripts must be separately reviewed before enabling; do not relax this policy silently. The workers.dev fallback remains usable but receives X-Robots-Tag: noindex; the official domain must not receive that header. Do not copy these headers to the Mini App. Keep default asset revalidation (query-string versions are not immutable hashed filenames). After relevant main pushes the Public website release audit runs automatically. It can also be run manually after Cloudflare deployment. The workflow is independent of the older bot/Pages production monitor, and is not an indexing status check.

### Manual release verification
After Cloudflare finishes deploying the intended main revision, open GitHub Actions → Public website release audit → Run workflow, choose main, and leave `verify_release` checked. This compares versioned core assets and any approved MP4 files on both domains. If an older revision is still deployed, or edge HTML transformations are enabled, strict parity can fail; inspect the reported URL. Uncheck the option only when intentionally checking availability and security headers without release identity. Neither mode verifies Google indexing, real iPhone performance or video decoding.

The landing no longer fetches product data or renders product cards. The shop shortcut points to #shops. Read-only diagnostics and bot/Mini App product flows are separate and unchanged in behavior. Strict release audit now expects seven versioned CSS/JS assets plus HTML.

Strict verification also compares both published PNG icons and validates the actual HTTP MIME type for every core asset. It streams each response within the expected local byte limit, reports failures across each check group, and tests isolated paths on both domains. This remains a read-only audit, not a deployment or a performance measurement.

### Automatic release verification
A relevant push to main starts the same strict read-only audit for that exact commit. Independent Cloudflare deployment may lag, so it tries at most three times (30/60-second delays, 150 seconds per attempt), then fails with the expected revision if parity is not established. A newer main audit cancels an older run. No Cloudflare credentials, deployment permissions, new service or paid runner is used. If deployment takes longer, use the manual workflow after it completes. A passing GitHub PR check does not establish live release parity.

### If strict parity fails on both domains
Inspect the live asset version tags and cache metadata emitted by the audit, then open the avtoa1-web Worker's Deployments → View Build History. Compare the newest successful production build's Git revision to main. In Settings → Build verify repository, production branch main, commands above and inclusion of links/*, deploy/avtoa1-web/* and icons/* in watch paths. Retry the latest intended build if necessary. Do not weaken CSP or change DNS to fix a release mismatch. No Cloudflare credentials are needed for the read-only audit.
