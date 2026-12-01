# AVTO A1 — final production verification gates

PR CI, fake RTDB integration tests and Firebase rules emulator provide different evidence from real deployment. Do not mark release complete solely because CI is green.

- [ ] Verify current Pages deployment, Worker deployed version and bot version against intended commit. Record evidence, never secrets.
- [ ] Confirm scheduled backup succeeds, encrypted artifact is downloadable by an authorized operator, and passphrase is stored separately. Verify a restore in an isolated disposable Firebase project, never overwrite production to test recovery.
- [ ] In an isolated Firebase project, run concurrent duplicate order submissions, cancellations, cashback reservation/refund, response-loss and expired-lease takeover including stale original owner. Check stock/ledger/order totals and exact-once effects. No destructive production load test.
- [ ] Measure cold/warm catalog search and memory on real iPhone and Android Telegram WebViews, including network interruption and recovery, three card styles, themes, stories, banners, search, cart and checkout. Record devices, dataset and timings. Use a test environment for test orders.
- [ ] Confirm production bot token rotation if historical exposure occurred; confirm access policies and backup passphrase without copying secrets into GitHub comments or logs.
- [ ] Verify monitoring and rollback: known good release, scoped cache recovery, operator contact, and restore rehearsal evidence.

A regression test or green PR is not evidence that the actual production environment was exercised. Keep unchecked items open until independently verified.

## Evidence recorded on 2026-12-01

- Pages: deploy run 46596239716 succeeded for commit 18ce4ec88eb741993e1df3f01b26a3f212e88ad8.
- Worker: operator reported deployment and successful Mini App opening; exact content digest not independently checked.
- Catalog: operator reported completion of image regression smoke test after PRs 405–407; no device timing measurements recorded.
- CI: PR #406 and #407 passed; actual local Firebase emulator tests cover duplicate commit, competing stock reservations, refund/cancellation, lost acknowledgment, stale owner recovery and synthetic export/restore.
- Production backup: no recent successful run independently verified. Use Actions → Bazaning zaxira nusxasi → Run workflow on main; never expose the passphrase or service-account JSON. A green encryption verification is not a real production restore test.
- Production monitoring checks Pages, Worker input validation, and latest successful backup artifact metadata. It does not verify Oracle bot availability, real Telegram authorization, live order correctness, or decrypt the artifact.
- Do not create a real customer order, change live stock, or restore production for testing without a controlled operator procedure. Use the emulator or isolated test database.
