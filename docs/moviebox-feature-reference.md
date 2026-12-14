# MovieBox feature reference

Source reviewed: https://moviebox-pi-six.vercel.app/
Catalogue source: https://moviebox-pi-six.vercel.app/api/catalogue
Dashboard source: https://moviebox-pi-six.vercel.app/dashboard
Stats source: https://moviebox-pi-six.vercel.app/api/stats

Observed product features on 2026-12-14:

- Public API marketplace-style homepage.
- Seven categories: Movies, Sports, Live TV, Music, Novels, News and Shorts.
- Endpoint catalogue with request methods, paths, descriptions and parameters.
- Interactive endpoint tester and copyable requests.
- Registration/login and an issued demo API key.
- Dashboard showing API key and plan/usage information.
- Plans with daily quotas and M-Pesa upgrade/renewal flow.
- API key authentication through x-api-key or ?apikey=.
- Public operational status and request statistics.

The IAN TECH AI implementation intentionally adapts the marketplace, catalogue, tester, scoped-key, quota and integration patterns for AI capabilities. It does not copy or proxy unauthorized copyrighted media streams/downloads. Media categories require authorized upstream providers and credentials.

## Latest public observations

The landing page presents itself as “Cinemax API — by Bera Tech” and advertises a marketplace-style REST API for movies, sports, live TV, music and novels. It currently reports 33 APIs across 7 categories and a demo allowance of 100 requests per day. Public plan examples shown are Demo (100 requests/day, free), Personal (KES 300/month, 3,000 requests/day), Pro (KES 800/month, 15,000 requests/day), and Reseller (KES 2,000/month, 60,000 requests/day). These figures belong to the referenced site and are not copied as IAN TECH AI pricing.

The public category counts are Movies (7), Sports (13), Live TV (1), Music (2), Novels (4), News (1), and Shorts (5). The site also exposes a dark public marketplace homepage, inline endpoint testers, JSON response envelopes, copyable requests, health/status messaging, registration, login, a dashboard, API-key management, usage statistics, plan upgrades, and M-Pesa/PayHero payment messaging. Its public key convention is `cx_...`, sent as `x-api-key` or `?apikey=`; IAN TECH AI `ITAI_...` keys are not accepted by it.

Some public descriptions advertise playback/download links or HLS streams. IAN TECH AI must not proxy, scrape, download, bypass DRM, bypass geo-blocking, or redistribute unlicensed copyrighted media. Future media connectors require an authorized upstream provider and server-side credentials. Safe adaptations are the catalogue layout, endpoint discovery, inline tester, copyable curl examples, scoped keys, quota and usage dashboards, status indicators, integration documentation, and provider configuration. IAN TECH AI already contains these safe equivalents and should extend them without copying proprietary code or protected media content.
