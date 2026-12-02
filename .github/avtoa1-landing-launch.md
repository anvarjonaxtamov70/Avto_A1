# AVTO A1 public landing — launch checklist

## Current release
- Approved V6 light and black-gold themes, Uzbek/Russian and existing native links are retained.
- Canonical URL is the existing GitHub Pages /Avto_A1/links/ path. No custom domain has been configured.
- Open Graph and Twitter metadata use the existing 512px brand icon. Actual preview depends on each platform's cache and preview support.
- Local business structured data includes the public business contact and map coordinates. No fabricated hours, reviews, prices or ratings.
- Submit the landing URL and links/sitemap.xml in a verified Search Console property. Indexing is not guaranteed.

## Analytics activation (not active by default)
1. Create an owner-controlled Google Analytics 4 property and web stream. Use the real G- measurement ID in the landing's avtoa1-analytics-id meta element. This is a public identifier, not an API secret.
2. Turn off enhanced measurement for this stream, particularly automatic outbound clicks, URL/form/search tracking and automatic history pageviews. Disable advertising personalization, Google Signals and unnecessary data sharing in the property.
3. Register an event-scoped custom dimension named destination with event parameter destination. Event avtoa1_outbound uses only the seven fixed destination labels. Do not interpret clicks as completed orders or unique people.
4. Review the privacy notice and applicable data protection obligations before activation; consent is optional and can be withdrawn in the footer. No Google tag loads until affirmative consent. Verify network requests, cookie settings and consent behavior with the live property before public launch. Mock tests only verify our event queue, not delivery to Google.
5. Confirm page_view and avtoa1_outbound in GA4 Realtime/DebugView; measure retail_bot and wholesale_bot separately. Analytics is necessarily partial because some visitors decline or block it.

Google references:
https://developers.google.com/tag-platform/security/guides/consent
https://developers.google.com/analytics/devguides/collection/ga4/reference/config

## Domain activation — isolated from the existing mini-app
- Wait for registrar contract, verified ownership and domain activation.
- Do not set the custom domain on the existing Avto_A1 GitHub Pages project: that would change its root/origin and could disrupt the mini-app.
- Publish only links/ as a standalone static site (e.g. dedicated Pages project), copying the existing icon assets into its own deployment. Verify icon paths and absolute social image URL.
- Configure avtoa1.uz and optionally www.avtoa1.uz using the standalone host's assigned DNS instructions; verify TLS and domain ownership. Do not replace unrelated DNS records.
- Update canonical, OG URL/image, structured data URLs, sitemap and analytics web stream to the verified HTTPS address; avoid duplicate indexing.
- Verify all seven links, both themes/languages, mobile first screen, metadata, TLS and the old Telegram mini-app separately. Keep rollback path and old URL functional until migration is verified.

GitHub Pages domain reference:
https://docs.github.com/en/pages/configuring-a-custom-domain-for-your-github-pages-site/about-custom-domains-and-github-pages
