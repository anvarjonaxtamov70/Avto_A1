# Security audit and response

The required PR validation job scans all tracked UTF-8 text with provider-specific patterns and sensitive filename checks. Its synthetic regression cases run before the scan. Binary/non-UTF-8 files and nonregular entries are skipped; it is not a guarantee that all credentials are detected. Public Firebase client configuration is not itself a secret. Never commit credentials, real cookies, or service-account JSON.

The separate **Security audit** workflow audits reachable Git history with Gitleaks, four Python requirements manifests (matching their Docker Python versions), and the Android npm lockfile. It uses read-only permissions and does not deploy, change production dependencies, or write to the database. Historical findings can make this workflow red even when the required PR validation passes. Findings are logged as metadata only, not credential values. No raw secret report is uploaded.

Python requirements are not locked: pip-audit resolves a candidate environment today, not the exact versions installed on production hosts. Inventory deployed packages separately and plan compatible lockfiles. npm audit includes development packages; distinguish runtime and build-time exposure before upgrading. No vulnerability suppression or automatic dependency updates are performed.

## Operator response
1. Review GitHub Security / Dependabot alerts. Record package, severity, affected version and remediation without recording secrets.
2. For a possible leaked credential, confirm in the provider console, revoke/rotate there first, then update the relevant Worker/bot/Actions secret safely. Never paste secret values into chat, GitHub issues, PRs or logs.
3. Review historical findings by rule, file and commit. Do not rewrite history or force-push main as part of routine remediation. Coordinate any necessary history cleanup after rotation and backups.
4. Re-run audits after fixes. Keep known findings open until reviewed; a green syntax test alone is not proof of no vulnerabilities.
