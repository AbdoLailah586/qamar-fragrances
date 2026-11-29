# Qamar Fragrances — Codebase & Hardening Reference

## Architecture Map

| Layer | Key Files |
| --- | --- |
| Edge & Headers | `middleware.ts`, `lib/edgeShield.js`, `vercel.json`, `public/robots.txt` |
| Auth, Sessions & RBAC | `lib/session.js`, `lib/access.js`, `lib/totp.js`, `lib/googleCredential.js`, `api/send-otp.js`, `api/verify-otp.js`, `api/google-auth.js` |
| Rate Limiting & Bot Protection | `lib/rateLimit.js`, `src/main.tsx` (`botid`) |
| Store API & Order Engine | `api/store.ts`, `server/store.ts`, `server/orderWrites.ts` |
| Payments & Webhooks | `server/paymentGateway.ts`, `api/payment-callback.ts` |
| Notifications | `lib/mailer.js`, `server/mailer.ts`, `server/whatsappCrm.ts` |
| Media & Feeds | `api/media.ts`, `api/sitemap.js`, `api/meta-feed.js`, `api/og-product.js`, `src/utils/imageUpload.ts` |
| Database Schema | `migrations/001_initial_schema.sql`, `migrations/002_whatsapp_notifications.sql`, `migrations/003_payment_gateway.sql` |
| Frontend Context & Services | `src/App.tsx`, `src/context/AuthContext.tsx`, `src/context/StoreContext.tsx`, `src/services/neonDb.ts`, `src/services/offlineCatalog.ts` |
| Storefront Pages & UX | `src/pages/Home.tsx`, `src/pages/Shop.tsx`, `src/pages/ProductDetails.tsx`, `src/pages/Checkout.tsx`, `src/pages/OrderSuccess.tsx`, `src/pages/OrderDetails.tsx`, `src/pages/OrderTracking.tsx`, `src/pages/Profile.tsx`, `src/pages/PolicyPage.tsx`, `src/pages/ContactUs.tsx` |
| Components & Utils | `src/components/Navbar.tsx`, `src/components/Footer.tsx`, `src/components/ProductCard.tsx`, `src/components/CookieBanner.tsx`, `src/components/AuthModal.tsx`, `src/components/ContentProtection.tsx`, `src/utils/seo.ts`, `src/utils/metaPixel.ts`, `src/utils/policyDefaults.ts` |
| Admin ERP | `src/pages/admin/AdminDashboard.tsx`, `src/pages/admin/SystemAdminPanel.tsx`, `src/pages/admin/OrdersCrmSupportPanel.tsx`, `src/pages/admin/InventoryAndCatalogPanel.tsx`, `src/pages/admin/UsersCrmPanel.tsx`, `src/pages/admin/MarketingAdToolsCard.tsx`, `src/pages/admin/PaymentGatewaySettingsCard.tsx`, `src/pages/admin/AdminEmailSettingsCard.tsx`, `src/pages/admin/PolicyPagesEditorCard.tsx` |
| Tests & Scripts | `tests/qamar-store.test.mjs`, `scripts/build_pwa.mjs`, `scripts/seed_qamar_db.mjs` |

## Verification Commands

- TypeScript check: `npx tsc --noEmit`
- Unit & contract tests: `npm test`
- Production build: `npm run build`
- Dependency CVE check: `npm audit --omit=dev`
