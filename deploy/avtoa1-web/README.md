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

Only the explicit public asset list is published, not internal documentation or any backend code. After deployment verify the generated workers.dev address, catalog, images and all links. After the Cloudflare DNS zone is active, attach avtoa1.uz as a custom domain under this new Worker's Domains & Routes. Do not add a CNAME to the existing GitHub Pages repository. The owner confirmed the custom domain avtoa1.uz opens on 2026-12-02. Canonical metadata, social preview and sitemap now target https://avtoa1.uz/. The isolated build generates robots.txt at the domain root. Keep existing dashboard-managed custom domain and workers.dev fallback; do not specify a replacement routes list. Verify HTTPS, sitemap, robots and assets after every deployment. Submit sitemap via Google Search Console after ownership verification. Do not modify the existing Mini App origin.
