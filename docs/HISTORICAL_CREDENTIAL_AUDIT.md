# Historical credential audit ledger — 2026-12-08

Source: security audit run 47994560652, history job 147234771960. All 29 reported source lines were inspected at their respective historical commits; classification is based on source context, not provider confirmation. No credential values or hashes are stored here. Occurrences are not unique credentials.

| Group | Occurrences | Required evidence before resolution |
| --- | ---: | --- |
| ImgBB upload key | 22 | Identify all historical distinct keys in owner-controlled provider account; revoke/rotate affected keys, verify old credentials fail, verify new Worker upload and existing media. |
| Firebase client config | 4 | Verify each project's key is intended for client use, applicable API restrictions, and database/auth rules. Do not revoke blindly. |
| Standalone Google API key | 1 | Identify owner, enabled API restrictions, usage and rotation/revocation evidence. Historical script is not present in this PR. |
| Admin reset test fixture | 2 | Verify fixture-only values never used live; configure fresh ADMIN_RESET_PASSWORD and verify fail-closed route in staging. |

The old default admin-reset password digest was removed from Worker source and generated Worker in this PR. Reset fails closed if ADMIN_RESET_PASSWORD is missing or invalid; the required secret must be 12–128 characters, nonblank. Provision a high-entropy unique secret in the owner-controlled environment. Current deployed behavior is not verified. The ImgBB literal regression scanner was also expanded. None of these code changes revokes an existing credential.

No history finding has been suppressed or approved. The full history audit stays strict and red pending external evidence and exact per-finding adjudication. Do not force-push or perform a blanket allowlist. If active abuse is observed, revoke immediately rather than waiting for normal release sequencing.

## Finding inventory (metadata only)

| # | Rule | File | Line | Commit | Classification |
| ---: | --- | --- | ---: | --- | --- |
| 1 | gcp-api-key | `frontend/scripts/main/01-bootstrap.js.part` | 352 | `112fcc4a1d1d75fe489de1e0381cdcdac1585b52` | Firebase client config |
| 2 | generic-api-key | `frontend/scripts/main/01-bootstrap.js.part` | 350 | `112fcc4a1d1d75fe489de1e0381cdcdac1585b52` | ImgBB upload key |
| 3 | generic-api-key | `.github/test-admin-reset.js` | 39 | `4927c802fd762b0fd8150e3b4429c57335c80620` | Admin reset test fixture |
| 4 | generic-api-key | `.github/test-admin-reset.js` | 631 | `4927c802fd762b0fd8150e3b4429c57335c80620` | Admin reset test fixture |
| 5 | generic-api-key | `frontend/scripts/13-inline.js` | 350 | `125fcf094697797f5c5a6cb6847234a7e9e3e1c4` | ImgBB upload key |
| 6 | gcp-api-key | `frontend/scripts/13-inline.js` | 352 | `125fcf094697797f5c5a6cb6847234a7e9e3e1c4` | Firebase client config |
| 7 | gcp-api-key | `clean.py` | 3 | `f8f5ef843e2485208753ec249292334ee950124e` | Standalone Google API key |
| 8 | gcp-api-key | `ivy_jewelry_cosmetics/index.html` | 885 | `1b945d3254de9df81646167c05759615b01b066e` | Firebase client config |
| 9 | gcp-api-key | `index.html` | 5802 | `8c8fe08b8672419a4972606c478e4a0983c142f7` | Firebase client config |
| 10 | generic-api-key | `index.html` | 3284 | `084ba1ce4708d1b43fc2c2394e053e5584a3d858` | ImgBB upload key |
| 11 | generic-api-key | `index.html` | 3221 | `62383db378c94ef5a97efe992f095ba9ab4979ec` | ImgBB upload key |
| 12 | generic-api-key | `index.html` | 1315 | `a1f0f856e915f00da03db50d0291859e988e2a8b` | ImgBB upload key |
| 13 | generic-api-key | `index.html.backup` | 3439 | `ca6ca7677d8dd83bd726ddb12aaa9def319bf3ae` | ImgBB upload key |
| 14 | generic-api-key | `index.html` | 1522 | `08a0fcf9631597fd56fa9d9670f90bb8654ba127` | ImgBB upload key |
| 15 | generic-api-key | `index.html` | 1522 | `cddbd67b795751bc20a8c772eed37babfe833416` | ImgBB upload key |
| 16 | generic-api-key | `index.html` | 1611 | `2f44d68aaefc73baa84ffa7103fef65576cb07a2` | ImgBB upload key |
| 17 | generic-api-key | `index.html` | 3497 | `fa796e4b54e2fdf9fba348d65242ea1569667a82` | ImgBB upload key |
| 18 | generic-api-key | `index.html` | 1623 | `9a5c4555df2d3aa315d55471671e91346d1cede6` | ImgBB upload key |
| 19 | generic-api-key | `index.html` | 1344 | `f263d6339bb014264f706519f2d065f619fc206a` | ImgBB upload key |
| 20 | generic-api-key | `index.html` | 1625 | `bc5e3edf4e11ef4be960d9bd158fb9700ae32bb8` | ImgBB upload key |
| 21 | generic-api-key | `index.html` | 3 | `a00cdf75602b136ce9e9ce8398d3dec9e7ec1195` | ImgBB upload key |
| 22 | generic-api-key | `index.html` | 1522 | `36f34fa0e6ad4b5a684bcadc2116c90c6f1653ea` | ImgBB upload key |
| 23 | generic-api-key | `index.html` | 1625 | `755cbb2a6e2f09a118e8bafdc67e3f46837c279d` | ImgBB upload key |
| 24 | generic-api-key | `index.html` | 3497 | `4e69d44f6fc71e9393a7ada9f1733e19c2cd16ee` | ImgBB upload key |
| 25 | generic-api-key | `index.html` | 3497 | `e187fdf4ad81ff022c79392c22381f6769fa3c12` | ImgBB upload key |
| 26 | generic-api-key | `index.html` | 292 | `87aa55f35b67828b1a4ef7cf4db92c7dd444334a` | ImgBB upload key |
| 27 | generic-api-key | `index.html` | 667 | `c04187f4673e6d8ed1bdd2fc3d5a34020ae18ac0` | ImgBB upload key |
| 28 | generic-api-key | `index.html` | 1749 | `b3fcd5afdb2e94431a650443e92dc844a6483de2` | ImgBB upload key |
| 29 | generic-api-key | `index.html` | 1572 | `11427b3e8a03672414cf6701c06997a60e01207e` | ImgBB upload key |

## 2026-12-14 — exact occurrence reconciliation and operator evidence

Read-only review of security audit run [48008292460](https://github.com/anvarjonaxtamov70/Avto_A1/actions/runs/48008292460), history job 147279879334, PR head `63d5d5197bbd8869d84957b38b56f1fb5c3891fa`. Compared all (RuleID, File, StartLine, Commit) tuples against the above ledger: 29/29 unique occurrences match, zero missing and zero new. All six other security-audit jobs succeeded. This is a source/CI finding inventory, not a provider-side revocation or deployment attestation.

Historical source lines were retrieved at their exact commits and literal values compared in memory only. No credential values, hashes, prefixes or raw snippets were printed or committed. The following aliases are local inventory labels, not provider IDs. Row 21 contains multiple quoted strings; the ImgBB assignment, rather than unrelated string literals, identifies its group.

| Inventory alias | Ledger rows | Occurrences | Required verification |
| --- | --- | ---: | --- |
| IMG-A | 2, 5, 10, 13 | 4 | Exposed historical upload key; also found in current main canonical bootstrap; coordinated cutover then revocation, or immediate revocation if abuse. |
| IMG-B | 11 | 1 | Distinct historical upload key; identify provider account and establish revocation/non-validity. |
| IMG-C | 12, 14–29 | 17 | Distinct historical upload key; identify provider account and establish revocation/non-validity. |
| FB-A | 1, 6, 9 | 3 | One client key; verify intended Firebase-only use, API restrictions and authorization rules. |
| FB-B | 8 | 1 | A different Firebase client key in historical Ivy frontend; verify its own project/account and restrictions separately. |
| GOOG-A | 7 | 1 | Standalone Google key; determine owner and use, review restrictions, rotate/revoke if exposed or unnecessary. |
| FIX-A | 3 | 1 | Distinct admin-reset test literal; establish fixture-only use and no deployed reuse. |
| FIX-B | 4 | 1 | Separate admin-reset test literal; same verification as FIX-A. |

The 22 ImgBB occurrences resolve to **three distinct historical upload-key literals**, the four Firebase occurrences to **two distinct client-key literals**. One standalone Google key and two separate test literals complete the inventory. Distinct source literals do not establish that any of them still authenticate.

Current-main source cross-check at `9567ddb7d122d40fcb6b56f6df110af737d1cbd6`: IMG-A is still present in `frontend/scripts/main/01-bootstrap.js.part`. None of IMG-A/B/C is present in the corresponding PR bootstrap, PR stories module or PR Worker upload source. The PR Worker upload source references the server-side secret and explicit enable flag. This limited source check does not establish that no other copies exist, that the Worker is deployed or that any provider key is inactive.

### Owner-controlled closure checklist (all pending)

1. In the ImgBB account(s), match IMG-A/B/C to the historical assignment locations above privately. Record provider key identifiers only if non-secret, current status and UTC evidence timestamp. If an account cannot be located, leave that group unresolved; do not assume a missing account means the key is revoked. If unauthorized use is detected, revoke affected keys immediately even if uploads are temporarily interrupted.
2. Create a fresh upload credential in an owner-controlled account. Configure `IMGBB_API_KEY` only as a secret on an isolated staging Worker; enable `IMGBB_UPLOAD_ENABLED` only there. Keep production unchanged. Test real product and story uploads, Telegram/Firebase admin authorization, non-admin rejection, supported formats, size caps and existing stored images.
3. Obtain explicit release approval before changing production. Follow the ordered cutover in [SECURITY_AUDIT.md](SECURITY_AUDIT.md). Verify the replacement route before switching clients, revoke the old credential(s), and verify old credentials cannot authorize uploads using provider-side evidence or an owner-controlled minimal test. Do not expose keys or raw responses in screenshots, chat, CI, PRs or evidence artifacts. Never delete hosted images as part of key rotation.
4. For FB-A and FB-B, verify the corresponding Firebase project ownership, API restrictions, enabled APIs, and RTDB/Firestore/Storage authorization rules as applicable. Treat GOOG-A separately: inspect the owner project, API use, restrictions and billing/usage; rotate or revoke if required. Do not indiscriminately revoke Firebase client keys.
5. Establish fixture-only use for FIX-A and FIX-B; independently provision a fresh high-entropy `ADMIN_RESET_PASSWORD` as a staging Worker secret and verify missing/invalid configuration fails closed. Any production secret change needs a separate approved release.
6. Record for each alias: owner/account verified, classification, action taken, UTC timestamp, evidence reference with no secret material, reviewer and remaining risk. All eight groups remain unverified at the provider/deployment boundary as of this review. Reconcile against a new strict scan; never convert source classification alone into an allowlist or a passing audit. No history rewrite, force push, scanner suppression or production deployment is authorized by this inventory.

Official references: https://api.imgbb.com/ and https://firebase.google.com/docs/projects/api-keys .
