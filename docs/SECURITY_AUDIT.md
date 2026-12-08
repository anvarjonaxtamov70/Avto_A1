# Security audit and response

The required PR validation job scans all tracked UTF-8 text with provider-specific patterns and sensitive filename checks. Its synthetic regression cases run before the scan. Binary/non-UTF-8 files and nonregular entries are skipped; it is not a guarantee that all credentials are detected. Public Firebase client configuration is not itself a secret. Never commit credentials, real cookies, or service-account JSON.

The separate **Security audit** workflow audits reachable Git history with Gitleaks, four Python requirements manifests (matching their Docker Python versions), and the Android npm lockfile. It uses read-only permissions and does not deploy, change production dependencies, or write to the database. Historical findings can make this workflow red even when the required PR validation passes. Findings are logged as metadata only, not credential values. No raw secret report is uploaded.

Python requirements are not locked: pip-audit resolves a candidate environment today, not the exact versions installed on production hosts. Inventory deployed packages separately and plan compatible lockfiles. npm audit includes development packages; distinguish runtime and build-time exposure before upgrading. No vulnerability suppression or automatic dependency updates are performed.

## Operator response
1. Review GitHub Security / Dependabot alerts. Record package, severity, affected version and remediation without recording secrets.
2. For a possible leaked credential, confirm in the provider console, revoke/rotate there first, then update the relevant Worker/bot/Actions secret safely. Never paste secret values into chat, GitHub issues, PRs or logs.
3. Review historical findings by rule, file and commit. Do not rewrite history or force-push main as part of routine remediation. Coordinate any necessary history cleanup after rotation and backups.
4. Re-run audits after fixes. Keep known findings open until reviewed; a green syntax test alone is not proof of no vulnerabilities.

## 2026-12-08: ImgBB and historical findings — staged remediation

The historical Gitleaks audit reports 29 findings (5 Google-pattern and 24 generic-pattern). Counts are occurrences, not 29 unique active secrets. Reviewed examples include public Firebase client configuration, a standalone Google API client key, legacy ImgBB upload keys and admin-reset test fixtures. Confirm the remaining contexts and account ownership without copying values. Do not exempt all generic findings or all Google keys: check each exact occurrence, key restrictions, intended use and revocation evidence. Public Firebase config is not a substitute for RTDB authorization rules.

Current product and stories image upload clients still contain/reference the historical browser-side ImgBB key. Never provision the replacement key in frontend source, generated HTML, client storage, APK or public build artifacts. The new Worker POST /imgbb-upload accepts raw JPEG/PNG/WebP/GIF bytes (maximum 8 MiB), verified Telegram admin initData or Firebase admin ID token, rejects ambiguous auth, oversized and incompatible payloads, and forwards only to the fixed ImgBB API using a Worker secret. Header checks are not full image decoding. The response exposes only an allowlisted HTTPS image URL; no provider deletion URL, raw error or key. This route is OFF unless IMGBB_UPLOAD_ENABLED is exactly true and IMGBB_API_KEY is configured. No live secret was provisioned, and the client is not switched in this change.

Ordered release gates:
1. Review the ImgBB account and any unauthorized usage. Obtain a new key in the owner-controlled provider console; keep it out of Git and chats. Provision it directly as a Cloudflare Worker secret in an isolated staging environment. Keep the production route disabled.
2. Enable the staging route and test actual uploads, admin/non-admin authentication on Telegram and Android, representative formats, file sizes, and provider error handling. Verify free-plan CPU/memory behavior and suitable bounds; the current 8 MiB cap is deliberate but needs device acceptance.
3. Switch both product upload and stories upload clients to the authenticated route, removing the browser key and direct provider fallback. Rebuild canonical source artifacts and verify no secret is present in client output; test product editing and image rendering. Keep existing stored URLs intact.
4. Coordinate the production Worker and client cutover, then revoke the exposed old key and verify it no longer works. If evidence shows active abuse, revoke promptly even if legacy uploads need to be temporarily paused. Verify upload availability and existing media; do not delete hosted images.
5. Review each historical occurrence in the provider consoles; document non-secret classifications and rotation/revocation evidence. Only exact reviewed false positives or demonstrably revoked values may be considered for scoped audited exceptions if required. No blanket suppression, history rewrite or force-push. The strict history audit remains red until properly resolved.

Official ImgBB protocol: https://api.imgbb.com/.
