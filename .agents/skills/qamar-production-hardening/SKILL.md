---
name: qamar-production-hardening
description: Production security, reliability, database scalability, Core Web Vitals performance, skeleton UX, SEO/feeds/analytics, and privacy/e-invoice compliance checklist for Qamar Fragrances. Use when auditing, hardening, optimizing, or extending qamar-fragrances backend APIs, checkout/payments, authentication, database queries, storefront UI, feeds, or legal compliance.
---

# Qamar Fragrances Production Hardening

Apply this checklist when implementing or reviewing features in `qamar-fragrances`.

## 1. Security & Access Control

- **Server-side pricing & shipping validation**: Never trust client-submitted `price`, `unitPrice`, `subtotal`, `shipping_fee`, or `total`. Recompute every item price from `products` / `variants` (requiring explicit variant match when variants exist) and recompute shipping from `store_settings` (`governorate_shipping_rates`, `governorate_shipping_rules`, `free_shipping_threshold`) inside the server transaction.
- **Authorization & IDOR**: Verify resource ownership (`user.email`, `user.id`, or signed HttpOnly capability cookie) or explicit RBAC section (`lib/access.js`) on every read and mutation (`getOrderDetails`, `cancelOrder`, `retryOrderPayment`, `support_tickets`, `profile`).
- **Authentication, Passwords & Sessions**:
  - Hash passwords with `scrypt` (`lib/session.js`) and remove plaintext password fallbacks.
  - Enforce strong passwords, expiring single-use password reset tokens, and TOTP/Email OTP 2FA on all admin login paths (including `verifyLoginOtp`).
  - Revoke all `app_sessions` for a user on password change and expose a "Log out from all devices" (`logoutAllDevices`) flow with device session tracking.
- **Rate Limiting & Anti-Abuse**: Enforce distributed rate limits (`lib/rateLimit.js`) on login, OTP send/verify, password reset, TOTP, checkout, order tracking, and account deletion; enforce lockout after repeated failed login attempts.
- **Request & Upload Hardening**:
  - Enforce CSRF/origin checks (`Origin`, `Referer`, `Sec-Fetch-Site`) and strict CORS (no wildcard `*`).
  - Validate RPC argument shapes explicitly; never spread untrusted `...args`.
  - Verify image upload magic bytes (`JPEG`/`PNG`/`WebP`/`GIF`/`AVIF`) in `api/media.ts`, not just client MIME headers.
  - Maintain strict security headers in `vercel.json` including `Content-Security-Policy`, HSTS, `X-Frame-Options`, `X-Content-Type-Options`, and `Referrer-Policy`.
- **Secrets, Dependencies & Exposure**:
  - Never hardcode fallback HMAC/signing secrets in source files; require env secrets and encrypt sensitive DB settings at rest.
  - Keep `.env` untracked, scan git history regularly, block access to dotfiles/scripts/migrations/source maps, remove unused packages, and run `npm audit` (avoid vulnerable `xlsx` and outdated `nodemailer`).

## 2. Reliability, Scale & Operations

- **Idempotency**: Require client-generated `idempotency_key` (backed by unique DB constraint) on `createOrder` and payment session initiation so slow-network retries never double-charge or duplicate orders.
- **Error Handling & Admin Alerts**:
  - Never swallow errors silently. Persist critical errors and payment anomalies (`system_errors` / `audit_log`) without leaking internal DB/stack details to clients.
  - In `server/paymentGateway.ts`, verify callback amount matches `orders.total` and raise urgent WhatsApp + Email alerts if a gateway reports `paid` for a missing order or mismatched amount.
- **Background Jobs & External Timeouts**:
  - Offload slow non-blocking work (emails, WhatsApp notifications, invoice generation) via `waitUntil` + persistent `background_jobs` queue with retries; return immediate checkout confirmation to the user.
  - Set explicit `AbortSignal.timeout(...)` / socket timeouts on every external HTTP/SMTP call (Paymob, Kashier, Resend, Nodemailer, WhatsApp CRM, Nominatim, Google Auth).
- **Pagination & Database Indexing**:
  - Paginate orders, users, audit logs, notifications, reviews, and support tickets in both SQL (`LIMIT`/`OFFSET` or keyset + total count) and Admin/Profile UIs.
  - Maintain indexes on `orders(upper(order_number))`, `orders(lower(customer_email), created_at DESC)`, `orders(customer_phone)`, `orders(status, created_at DESC)`, `app_sessions(user_id)`, `users(lower(email))`, `product_reviews(product_id, status)`, and search/GIN indexes on `products`.
- **Staging & Backups**: Keep automated database backups + restore verification (`scripts/backup_neon_to_drive.mjs` + Neon snapshots/limits monitor) and separate preview/staging DB branches before production deploys.

## 3. Performance & Skeleton UX

- **Skeleton Loading**: Show shimmer skeletons (`baseColor` + moving `highlightColor`, with `grey-800` / `grey-700` dark-mode shades) matching the exact target card/page geometry during loading across Home, Shop, ProductDetails, OrderDetails, Profile, and Admin tables to eliminate layout shift (CLS).
- **Assets & Code Splitting**:
  - Serve product/hero assets in WebP/AVIF, use `loading="lazy"` + `decoding="async"` below the fold, `fetchPriority="high"` on LCP hero, and explicit dimensions.
  - Self-host subsetted fonts (`Cairo`/`Inter`) with only required weights.
  - Lazy-load every storefront route and heavy dependency (`xlsx`/Excel replacement, `leaflet`, `canvas-confetti`).
- **API, State & Queries**:
  - Deduplicate in-flight requests, debounce search/autocomplete (`250-300ms`), split hot vs cold React contexts, memoize cards, and virtualize/paginate large lists.
  - Avoid `SELECT *` and N+1 correlated subqueries; use aggregated CTEs, selective columns, Vercel-to-Neon region co-location (`fra1`), and runtime/CDN caching.
  - Roll back optimistic UI updates on server error.
- **Observability**: Instrument backend tracing (`@vercel/otel`), Real User Monitoring (Web Vitals / Speed Insights), and slow-3G mobile benchmarks before and after changes.

## 4. SEO, Product Feeds & Analytics

- Maintain `/sitemap.xml`, `robots.txt`, canonical tags, and Schema.org JSON-LD (`Store`, `Product` with approved reviews only, `BreadcrumbList`).
- Provide complete Meta Catalog (`CSV`/`XML`) and Google Merchant Center XML feeds (including `g:identifier_exists`, `g:shipping`, `g:size`, `item_group_id`).
- Integrate GA4 e-commerce tracking (`view_item`, `add_to_cart`, `begin_checkout`, `purchase`) alongside Meta Pixel, strictly gated behind user consent.

## 5. Legal, Privacy, E-Invoice & Accessibility

- **Arabic Legal Docs & Transparency**: Maintain Arabic Privacy Policy, Terms, Return/Exchange (14-day), and Shipping policies stating exact data retention periods, analytics/ad disclosures, non-AI-training guarantee, and parental/18+ age consent.
- **Granular Consent & User Rights**:
  - Gate analytics/pixels (`GA4`, `Meta Pixel`, non-essential tracking) until explicit opt-in; keep marketing/cookies separate from mandatory terms and unchecked by default.
  - Provide self-service "View/Export My Data", permanent account deletion with PII scrubbing across linked tables, and one-click marketing unsubscribe.
  - Include a 48-hour Data Breach Reporting & Incident Response workflow.
- **Business Identity & E-Invoices**:
  - Provide Admin Dashboard fields for Commercial Register (`commercial_register`), Tax ID (`tax_id`), legal entity name, and VAT rate; display them in Footer, Policies, and printable/QR-verified Electronic Invoices generated for every order.
- **Authenticity, Licensing & Accessibility**: Never display fake countdowns, fake viewer counters, or unapproved reviews; document library/font/image/map licenses; enforce WCAG accessibility (skip link, `htmlFor` labels, `aria-modal` dialogs, keyboard navigation, `:focus-visible`, sufficient contrast).

## Reference Map

- See [reference.md](reference.md) for the verified Qamar Fragrances file inventory, database tables, and audit gaps.
