BEGIN;

-- 1. User security, lockouts, token revocation, and consent preferences
ALTER TABLE users ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN IF NOT EXISTS password_changed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS failed_login_attempts INTEGER NOT NULL DEFAULT 0;
ALTER TABLE users ADD COLUMN IF NOT EXISTS locked_until TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_opt_in BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS marketing_unsubscribed_at TIMESTAMPTZ;
ALTER TABLE users ADD COLUMN IF NOT EXISTS age_confirmed BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE users ADD COLUMN IF NOT EXISTS ai_training_opt_out BOOLEAN NOT NULL DEFAULT true;

CREATE INDEX IF NOT EXISTS users_lower_email_idx ON users(lower(email));
CREATE INDEX IF NOT EXISTS users_phone_idx ON users(phone) WHERE phone <> '';

-- 2. Session device tracking & multi-device revocation
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS device_label VARCHAR(200) NOT NULL DEFAULT '';
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS user_agent TEXT NOT NULL DEFAULT '';
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS ip_masked VARCHAR(64) NOT NULL DEFAULT '';
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS last_active_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE app_sessions ADD COLUMN IF NOT EXISTS token_version INTEGER NOT NULL DEFAULT 1;

CREATE INDEX IF NOT EXISTS app_sessions_user_idx ON app_sessions(user_id, created_at DESC);

-- 3. Expiring single-use password reset tokens
CREATE TABLE IF NOT EXISTS password_resets (
  id VARCHAR(100) PRIMARY KEY,
  user_id VARCHAR(100) NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash CHAR(64) UNIQUE NOT NULL,
  expires_at TIMESTAMPTZ NOT NULL,
  used_at TIMESTAMPTZ,
  created_ip VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS password_resets_user_idx ON password_resets(user_id, expires_at DESC);
CREATE INDEX IF NOT EXISTS password_resets_expiry_idx ON password_resets(expires_at);

-- 4. Order idempotency, guest capability token, VAT & electronic invoice metadata, and lookup indexes
ALTER TABLE orders ADD COLUMN IF NOT EXISTS idempotency_key VARCHAR(120);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS guest_access_hash CHAR(64);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS vat_rate NUMERIC(5,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS vat_amount NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_number VARCHAR(100);
ALTER TABLE orders ADD COLUMN IF NOT EXISTS invoice_issued_at TIMESTAMPTZ;

CREATE UNIQUE INDEX IF NOT EXISTS orders_idempotency_unique_idx ON orders(idempotency_key) WHERE idempotency_key IS NOT NULL;
CREATE INDEX IF NOT EXISTS orders_upper_number_idx ON orders(upper(order_number));
CREATE INDEX IF NOT EXISTS orders_lower_email_created_idx ON orders(lower(customer_email), created_at DESC);
CREATE INDEX IF NOT EXISTS orders_customer_id_idx ON orders(customer_id);
CREATE INDEX IF NOT EXISTS orders_status_created_idx ON orders(status, created_at DESC);

-- 5. Supporting operational & search indexes
CREATE INDEX IF NOT EXISTS email_verifications_lookup_idx ON email_verifications(lower(email), verified, expires_at DESC);
CREATE INDEX IF NOT EXISTS product_reviews_product_status_idx ON product_reviews(product_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS support_tickets_phone_status_idx ON support_tickets(customer_phone, status);
CREATE INDEX IF NOT EXISTS support_tickets_access_idx ON support_tickets(access_hash);
CREATE INDEX IF NOT EXISTS support_messages_ticket_idx ON support_messages(ticket_id, created_at);
CREATE INDEX IF NOT EXISTS audit_log_created_idx ON audit_log(created_at DESC);
CREATE INDEX IF NOT EXISTS delivery_refusals_phone_idx ON delivery_refusals(customer_phone, created_at DESC);
CREATE INDEX IF NOT EXISTS active_carts_customer_idx ON active_carts(customer_id);
CREATE INDEX IF NOT EXISTS visitor_sessions_customer_seen_idx ON visitor_sessions(customer_id, last_seen_at DESC);
CREATE INDEX IF NOT EXISTS products_categories_gin_idx ON products USING GIN (categories);
CREATE INDEX IF NOT EXISTS products_size_options_gin_idx ON products USING GIN (size_options);

-- 6. Background job queue for slow async tasks (emails, WhatsApp, invoices, alerts)
CREATE TABLE IF NOT EXISTS background_jobs (
  id VARCHAR(120) PRIMARY KEY,
  job_type VARCHAR(80) NOT NULL,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(30) NOT NULL DEFAULT 'pending',
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 3,
  last_error TEXT,
  run_after TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  completed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS background_jobs_due_idx ON background_jobs(status, run_after ASC);

-- 7. Centralized persistent error & security monitoring logs
CREATE TABLE IF NOT EXISTS system_errors (
  id VARCHAR(120) PRIMARY KEY,
  severity VARCHAR(20) NOT NULL DEFAULT 'error',
  source VARCHAR(120) NOT NULL,
  message TEXT NOT NULL,
  context JSONB NOT NULL DEFAULT '{}'::jsonb,
  resolved BOOLEAN NOT NULL DEFAULT false,
  resolved_by VARCHAR(120),
  resolved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS system_errors_created_idx ON system_errors(resolved, severity, created_at DESC);

-- 8. 48-hour Data Breach reporting & compliance workflow
CREATE TABLE IF NOT EXISTS breach_reports (
  id VARCHAR(120) PRIMARY KEY,
  reporter_name VARCHAR(200) NOT NULL DEFAULT '',
  reporter_email VARCHAR(255) NOT NULL DEFAULT '',
  reporter_phone VARCHAR(40) NOT NULL DEFAULT '',
  user_id VARCHAR(100),
  summary TEXT NOT NULL,
  severity VARCHAR(30) NOT NULL DEFAULT 'high',
  status VARCHAR(30) NOT NULL DEFAULT 'open',
  admin_notes TEXT NOT NULL DEFAULT '',
  deadline_at TIMESTAMPTZ NOT NULL DEFAULT (NOW() + INTERVAL '48 hours'),
  notified_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS breach_reports_status_idx ON breach_reports(status, deadline_at ASC);

-- 9. Consent audit & one-click marketing unsubscribes
CREATE TABLE IF NOT EXISTS user_consents (
  id VARCHAR(120) PRIMARY KEY,
  user_id VARCHAR(100),
  session_id VARCHAR(120),
  email VARCHAR(255),
  essential BOOLEAN NOT NULL DEFAULT true,
  analytics BOOLEAN NOT NULL DEFAULT false,
  marketing BOOLEAN NOT NULL DEFAULT false,
  ai_training_opt_out BOOLEAN NOT NULL DEFAULT true,
  age_confirmed BOOLEAN NOT NULL DEFAULT false,
  ip_masked VARCHAR(64),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS user_consents_user_idx ON user_consents(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS marketing_unsubscribes (
  email VARCHAR(255) PRIMARY KEY,
  reason TEXT NOT NULL DEFAULT '',
  unsubscribed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 10. Real User Monitoring (Web Vitals telemetry)
CREATE TABLE IF NOT EXISTS rum_metrics (
  id VARCHAR(120) PRIMARY KEY,
  metric_name VARCHAR(24) NOT NULL,
  metric_value NUMERIC(12,3) NOT NULL,
  rating VARCHAR(20) NOT NULL DEFAULT 'good',
  path VARCHAR(255) NOT NULL DEFAULT '/',
  device_type VARCHAR(40) NOT NULL DEFAULT 'unknown',
  connection_type VARCHAR(40) NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS rum_metrics_created_idx ON rum_metrics(metric_name, created_at DESC);

COMMIT;
