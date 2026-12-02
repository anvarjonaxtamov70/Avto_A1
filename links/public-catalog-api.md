# Signature V19a — public catalog API

A new opt-in GET /public-catalog route is prepared in the existing Worker, with no changes to orders, authentication, stock writes or Firebase rules. It uses an anonymous bounded read of the same already-public products collection, not an admin access token. Response schema version 1 returns a maximum of 60 projected items with id, name, code, categories, image, available, price, new, hot and promo. Draft rows are excluded, invalid prices/images rejected, and expired flash prices are not quoted. No arbitrary path/query, customer data, internal costs, private notes or raw database rows are returned. Upstream errors expose generic status only. Response is a selection, not a complete catalog.

Rollout gates:
- Keep PUBLIC_CATALOG_ENABLED unset until a staging Worker passes checks with the intended public catalog database.
- Check actual endpoint response, CORS, bytes, mobile load time, empty source, image URLs and error behavior. Existing public /products access is unchanged; a sanitized route does not itself close that old exposure. Any rules migration requires a separate audit of existing Mini App/bot dependencies.
- Then explicitly enable on the correct Worker, deploy, verify its real URL, and switch the public landing in a separate PR. Do not point users at an unverified or disabled endpoint. Current landing remains on its existing data source.
- The development environment could not resolve the Firebase hostname; live blank-catalog cause is still unknown. Tests use mocked upstream, not production data.
- No new paid service is required by this change; real Worker and Firebase usage limits must still be monitored.

Next: verified connection, product detail and simple category filters (text search belongs in the Telegram shop), then evaluate an authenticated AI assistant using existing bot infrastructure. Existing /login-phone, /phone-verify, /merge-legacy and /session routes already implement Telegram-based identity workflows; review and extend those rather than creating parallel account systems. Google sign-in and Eskiz remain deferred until the site design and catalog are ready.
