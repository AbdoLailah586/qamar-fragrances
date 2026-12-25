import { neonDb, mapRowToOrder, logAudit } from '../server/store.js';
import {
  database,
  currentUser,
  issueSession,
  endSession,
  sameOrigin,
  passwordHash,
  passwordMatches,
  pendingSecondFactor,
  sessionToken,
  sessionTokenHash,
  revokeAllUserSessions,
  listUserSessions
} from '../lib/session.js';
import { generateTotpSecret, totpAuthUrl, verifyTotpCode } from '../lib/totp.js';
import { randomBytes, createHash, randomInt, timingSafeEqual } from 'node:crypto';
import { canAccessSection, isFullAdmin, normalizePermissions, publicUser, OWNER_EMAIL } from '../lib/access.js';
import { normalizePhone, sanitizeGoogleMapsUrl } from '../src/utils/deliveryAddress.js';
import { evaluateBundleOffers, normalizeBundleOffers } from '../src/utils/bundleOffers.js';
import {
  normalizeCustomGovernorates,
  normalizeGovernorateShippingRates,
  normalizeShippingConditionRules,
  resolveShippingDetails
} from '../src/data/governorates.js';
import { saveOrder, cancelOrder as cancelStoredOrder } from '../server/orderWrites.js';
import { buildServerOrderWhatsAppMessage, dispatchWhatsAppViaCrm, resolveCrmConfig } from '../server/whatsappCrm.js';
import {
  buildEnterpriseOtpEmail,
  dispatchAdminNotificationEmail,
  maskEmailAddress,
  resolveEmailConfig,
  sendEmail,
  stripEmailSecrets
} from '../server/mailer.js';
import {
  buildPasswordResetEmail
} from '../lib/mailer.js';
import {
  enforceRateLimitOr429,
  getRateLimitSecurityReport,
  resetRateLimitBucket,
  verifyBotIdIfActive
} from '../lib/rateLimit.js';
import {
  sanitizeText,
  validateStrongPassword,
  handleStrictCors,
  maskClientIp,
  safePublicErrorMessage
} from '../lib/security.js';
import {
  withSpan,
  recordSystemError,
  safeTokenMatches,
  ensureSystemErrorsTable,
  ensureBreachReportsTable
} from '../lib/monitoring.js';
import { enqueueBackgroundJob, ensureBackgroundJobsTable } from '../server/jobs.js';
import cronJobsHandler from './cron/jobs.js';
import { extractClientIp } from '../lib/rateLimit.js';
import {
  stripPaymentSecrets,
  toPublicPaymentGatewayState,
  shouldRouteOrderToGateway,
  createGatewayCheckoutSession,
  retryGatewayPaymentForOrder,
  resolveRequestOrigin,
  normalizeGatewayMethod
} from '../server/paymentGateway.js';

function appendSetCookie(res: any, cookieStr: string) {
  if (!res?.setHeader) return;
  const existing = typeof res.getHeader === 'function' ? res.getHeader('Set-Cookie') : undefined;
  if (!existing) {
    res.setHeader('Set-Cookie', cookieStr);
    return;
  }
  const list = Array.isArray(existing) ? [...existing, cookieStr] : [String(existing), cookieStr];
  res.setHeader('Set-Cookie', list);
}

function getGuestOrderTokensFromCookie(req: any): string[] {
  const cookies = String(req?.headers?.cookie || '');
  const raw = cookies
    .split(';')
    .map(c => c.trim())
    .find(c => c.startsWith('qamar_guest_orders='))
    ?.slice('qamar_guest_orders='.length);
  if (!raw) return [];
  try {
    return decodeURIComponent(raw)
      .split(',')
      .map(s => s.trim())
      .filter(s => /^[a-f0-9]{64}$/.test(s))
      .slice(-10);
  } catch {
    return [];
  }
}

function hasMatchingGuestOrderToken(req: any, savedHash?: string | null): boolean {
  if (!savedHash || !/^[a-f0-9]{64}$/.test(savedHash)) return false;
  const savedBuf = Buffer.from(savedHash, 'hex');
  for (const tok of getGuestOrderTokensFromCookie(req)) {
    const hashBuf = Buffer.from(createHash('sha256').update(tok).digest('hex'), 'hex');
    if (hashBuf.length === savedBuf.length && timingSafeEqual(hashBuf, savedBuf)) {
      return true;
    }
  }
  return false;
}

const fail = (status: number, message: string) => Object.assign(new Error(message), { status });
const forbidden = () => fail(403, 'هذا الإجراء غير متاح ضمن صلاحيات حسابك.');
const hasAny = (user: any, sections: string[]) => sections.some(section => canAccessSection(user, section));

function safeOtpMatch(expected: unknown, provided: unknown): boolean {
  const aStr = String(expected || '').replace(/\s+/g, '').trim();
  const bStr = String(provided || '').replace(/\s+/g, '').trim();
  if (!aStr || aStr.length !== bStr.length) return false;
  return timingSafeEqual(Buffer.from(aStr), Buffer.from(bStr));
}

async function issueAndSendLoginEmailOtp(params: {
  sql: any;
  req: any;
  email: string;
  name?: string;
  purpose: 'admin_login' | 'login';
  settings?: any;
  sendEmailFn?: (p: any) => Promise<any>;
}) {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (!cleanEmail || !cleanEmail.includes('@')) return { sent: false, error: 'بريد غير صالح.' };
  const emailCfg = resolveEmailConfig(params.settings);
  if (!emailCfg.configured && !params.sendEmailFn) {
    return { sent: false, error: 'إعدادات البريد غير مفعلة.' };
  }
  const recent = await params.sql`
    SELECT COUNT(*)::int AS count FROM email_verifications WHERE lower(email)=${cleanEmail} AND created_at>NOW()-INTERVAL '1 hour'
  `.catch(() => [{ count: 0 }]);
  if ((recent?.[0]?.count || 0) >= 12) {
    return { sent: false, error: 'تم إرسال رموز تحقق كثيرة مؤقتاً. انتظر قليلاً.' };
  }
  const otpCode = randomInt(100000, 1000000).toString();
  await params.sql`
    INSERT INTO email_verifications (email, code, expires_at) VALUES (${cleanEmail}, ${otpCode}, NOW() + INTERVAL '10 minutes')
  `;
  const originUrl = resolveRequestOrigin(params.req) || 'https://qamar-fragrances.com';
  const otpMail = buildEnterpriseOtpEmail({
    code: otpCode,
    recipientEmail: cleanEmail,
    recipientName: params.name,
    purpose: params.purpose,
    supportUrl: `${originUrl.replace(/\/$/, '')}/ar/contact-us`
  });
  const sender = params.sendEmailFn || sendEmail;
  const mailRes = await sender({
    to: cleanEmail,
    subject: otpMail.subject,
    text: otpMail.text,
    html: otpMail.html,
    settings: params.settings
  });
  return { sent: Boolean(mailRes?.success), error: mailRes?.error };
}

const productSections = ['products', 'inventory', 'quality', 'stocktake', 'reorder', 'labels', 'suppliers'];
const orderSections = ['overview', 'analytics', 'orders', 'crm'];

const policies: Record<string, string[]> = {
  toggleProductVisibility: ['products'],
  updateProduct: ['products'],
  bulkInsertProducts: ['products'],
  deleteProduct: ['products'],
  getAdminCollections: ['products', 'inventory'],
  createCollection: ['products'],
  updateCollection: ['products'],
  deleteCollection: ['products'],
  getAllUsers: ['users'],
  getUserInsights: ['users'],
  getGuestVisitors: ['users', 'crm'],
  getGuestInsights: ['users', 'crm'],
  getActiveCarts: ['crm'],
  updateOrderState: ['orders'],
  getOilReserves: ['oils', 'inventory', 'products'],
  upsertOilReserve: ['oils'],
  deleteOilReserve: ['oils'],
  getBottleSupplies: ['oils', 'inventory', 'reorder'],
  updateBottleSupply: ['oils', 'inventory'],
  upsertFragranceNotes: ['notes_finder', 'products'],
  getAuditLog: ['security'],
  getPickingList: ['fulfillment'],
  getDeliveryBoard: ['fulfillment'],
  updateOrderStatus: ['orders', 'fulfillment'],
  confirmPacking: ['fulfillment'],
  recordDeliveryRefusal: ['fulfillment'],
  getRefusalHistory: ['fulfillment'],
  getAllRefusals: ['fulfillment'],
  addSupplierQuote: ['suppliers'],
  getSupplierQuotes: ['suppliers'],
  listSupportTickets: ['support'],
  escalateSupportTicket: ['support'],
  closeSupportTicket: ['support'],
  getWishlistGap: ['overview', 'analytics'],
  updateStoreSettings: ['overview', 'products', 'settings'],
  saveBundleOffers: ['offers', 'settings'],
  getAllProductReviews: ['overview', 'products'],
  updateProductReviewStatus: ['overview', 'products'],
  deleteProductReview: ['overview', 'products'],
  getWhatsAppAdminConfig: ['whatsapp', 'settings'],
  saveWhatsAppAdminConfig: ['whatsapp', 'settings'],
  testWhatsAppConnection: ['whatsapp', 'settings'],
  getWhatsAppNotifications: ['whatsapp', 'orders'],
  sendOrderWhatsApp: ['whatsapp', 'orders', 'fulfillment'],
  sendTestWhatsApp: ['whatsapp', 'settings'],
  getEmailAdminConfig: ['emails', 'settings'],
  saveEmailAdminConfig: ['emails', 'settings'],
  testEmailConfig: ['emails', 'settings'],
  getEmailNotifications: ['emails', 'orders'],
  sendTestAdminEmail: ['emails', 'settings'],
  getPaymentGatewayAdminConfig: ['settings'],
  savePaymentGatewayConfig: ['settings'],
  testPaymentGatewayConfig: ['settings'],
  getSecurityShieldReport: ['security'],
  getMetaFeedConfig: ['overview', 'products', 'settings'],
  rotateMetaFeedToken: ['security', 'settings'],
  getOrdersPaginated: ['orders'],
  getUsersPaginated: ['users'],
  getSystemErrors: ['security'],
  resolveSystemError: ['security'],
  getBackgroundJobsSummary: ['security', 'orders'],
  retryBackgroundJobs: ['security', 'orders'],
  listBreachReports: ['security'],
  updateBreachReportStatus: ['security'],
  getRumSummary: ['analytics', 'security'],
  runRetentionCleanup: ['security']
};

function safeSettings(settings: any) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = stripEmailSecrets(stripPaymentSecrets(settings));
  delete copy.whatsapp_automation_url;
  delete copy.whatsapp_automation_email;
  delete copy.whatsapp_automation_pass;
  delete copy.meta_feed_token;
  delete copy.free_shipping_threshold;
  copy.payment_gateway_public = toPublicPaymentGatewayState(settings);
  return copy;
}

function safeProduct(product: any, privileged: boolean) {
  if (privileged) return product;
  const p = { ...product };
  delete p.cost_price;
  if (Array.isArray(p.variants)) {
    p.variants = p.variants.map((v: any) => {
      const copy = { ...v };
      delete copy.costPrice;
      return copy;
    });
  }
  return p;
}

const PUBLIC_GET_METHODS = new Set(['getProducts', 'getCollections', 'getStoreSettings', 'getFragranceNotes']);
const PUBLIC_CACHE_HEADER = 'public, max-age=0, s-maxage=30, stale-while-revalidate=120';

function parsePublicGetRequest(rawUrl: string) {
  const url = new URL(rawUrl || '/api/store', 'http://localhost');
  const method = url.searchParams.get('method') || '';
  if (!PUBLIC_GET_METHODS.has(method)) return null;
  if (method !== 'getProducts') return { method, args: [] as any[] };

  const params: Record<string, any> = { includeHidden: false };
  for (const key of ['limit', 'offset', 'minPrice', 'maxPrice']) {
    const val = url.searchParams.get(key);
    if (val !== null && val !== '') {
      const n = Number(val);
      if (Number.isFinite(n)) params[key] = n;
    }
  }
  for (const key of ['category', 'search', 'size', 'sort']) {
    const val = url.searchParams.get(key);
    if (val) params[key] = val;
  }
  return { method, args: [params] };
}

export async function execute(req: any, res: any, body: any, deps?: any) {
  const sql = deps?.sql || database();
  const store = deps?.store || neonDb;
  const method = body?.method;
  const args = Array.isArray(body?.args) ? body.args : [];
  if (typeof method !== 'string') throw fail(400, 'طلب غير صالح.');

  const user = deps && 'user' in deps ? deps.user : await currentUser(req, sql);

  if (method === 'getSession') return { success: true, user };
  if (method === 'logout') { await endSession(req, res, sql); return true; }

  if (method === 'completeSecondFactor') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'auth_2fa_ip',
        maxHits: 10,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:completeSecondFactor',
        message: 'تم تجاوز محاولات التحقق الثنائي. انتظر 15 دقيقة ثم أعد المحاولة.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const pending = await pendingSecondFactor(req, sql);
    if (!pending) {
      throw Object.assign(fail(401, 'انتهت جلسة التحقق أو كود المصادقة غير صالح.'), { code: 'TOTP_INVALID' });
    }
    const cleanCode = String(args[0] || '').replace(/\s+/g, '').trim();
    const totpValid = Boolean(pending.totp_enabled && verifyTotpCode(pending.totp_secret, cleanCode));
    let emailOtpRowId: any = null;
    if (!totpValid && cleanCode.length === 6 && pending.email) {
      const otpRows = await sql`
        UPDATE email_verifications SET attempts = attempts + 1
        WHERE id = (
          SELECT id FROM email_verifications
          WHERE lower(email) = ${String(pending.email).trim().toLowerCase()} AND verified = false AND expires_at > NOW()
          ORDER BY id DESC LIMIT 1
        ) AND attempts < 8
        RETURNING id, code
      `.catch(() => []);
      if (otpRows?.[0] && safeOtpMatch(otpRows[0].code, cleanCode)) {
        emailOtpRowId = otpRows[0].id;
      }
    }
    if (!totpValid && !emailOtpRowId) {
      throw Object.assign(fail(401, 'كود المصادقة غير صحيح أو انتهت صلاحيته.'), { code: 'TOTP_INVALID' });
    }
    if (emailOtpRowId) {
      await sql`UPDATE email_verifications SET verified = true WHERE id = ${emailOtpRowId}`.catch(() => {});
    }
    const claimed = await sql`DELETE FROM app_sessions WHERE token_hash=${pending.token_hash} AND two_factor_verified=false RETURNING user_id`;
    if (!claimed.length) throw forbidden();
    await issueSession(req, res, pending.id, sql);
    return { success: true, user: publicUser(pending) };
  }

  if (method === 'resendSecondFactorOtp') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'auth_2fa_resend_ip',
        maxHits: 6,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:resendSecondFactorOtp',
        message: 'تم إرسال رموز تحقق كثيرة مؤقتاً. انتظر قليلاً.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const tok = sessionToken(req);
    if (!/^[a-f0-9]{64}$/.test(tok)) throw fail(401, 'انتهت جلسة التحقق. أعد تسجيل الدخول.');
    const tokHash = createHash('sha256').update(tok).digest('hex');
    const pendingRows = await sql`
      SELECT u.* FROM app_sessions s JOIN users u ON u.id=s.user_id
      WHERE s.token_hash=${tokHash} AND s.two_factor_verified=false AND s.expires_at>NOW() LIMIT 1
    `;
    const pendingUser = pendingRows?.[0];
    if (!pendingUser) throw fail(401, 'انتهت جلسة التحقق. أعد تسجيل الدخول.');
    const settings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
    const sentRes = await issueAndSendLoginEmailOtp({
      sql,
      req,
      email: pendingUser.email,
      name: pendingUser.name,
      purpose: 'admin_login',
      settings,
      sendEmailFn: deps?.sendEmail
    });
    if (!sentRes.sent) throw fail(400, sentRes.error || 'تعذر إرسال الكود إلى البريد.');
    return { success: true, maskedEmail: maskEmailAddress(pendingUser.email), message: 'تم إرسال كود تحقق جديد إلى بريدك الإلكتروني.' };
  }

  if (method === 'requestLoginOtp') {
    const cleanEmail = String(args[0] || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) throw fail(400, 'أدخل بريداً إلكترونياً صالحاً.');
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'login_otp_ip',
        maxHits: 8,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:requestLoginOtp',
        message: 'تم إرسال أكواد دخول كثيرة مؤقتاً. انتظر قليلاً.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
      const rlEmail = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'login_otp_email',
        scopeKey: cleanEmail,
        maxHits: 6,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:requestLoginOtp',
        message: 'تم إرسال أكواد كثيرة لهذا البريد مؤقتاً. انتظر 15 دقيقة.'
      });
      if (rlEmail.limited) throw Object.assign(fail(429, rlEmail.error), { code: 'RATE_LIMITED' });
    }
    const userRows = await sql`SELECT id, name, email, role, admin_permissions FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    const found = userRows?.[0];
    if (found) {
      const settings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
      const isPriv = found.role === 'admin' || cleanEmail === OWNER_EMAIL || (Array.isArray(found.admin_permissions) && found.admin_permissions.length > 0);
      await issueAndSendLoginEmailOtp({
        sql,
        req,
        email: found.email,
        name: found.name,
        purpose: isPriv ? 'admin_login' : 'login',
        settings,
        sendEmailFn: deps?.sendEmail
      });
    }
    return {
      success: true,
      maskedEmail: maskEmailAddress(cleanEmail),
      message: 'إذا كان هذا البريد مسجلاً لدينا، فقد أرسلنا إليه كود دخول مكوناً من 6 أرقام.'
    };
  }

  if (method === 'verifyLoginOtp') {
    const cleanEmail = String(args[0] || '').trim().toLowerCase();
    const cleanCode = String(args[1] || '').replace(/\s+/g, '').trim();
    if (!cleanEmail || cleanCode.length !== 6) throw fail(400, 'أدخل البريد الإلكتروني وكود التحقق المكون من 6 أرقام.');
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'verify_login_otp_ip',
        maxHits: 10,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:verifyLoginOtp',
        message: 'تم تجاوز محاولات إدخال الكود مؤقتاً.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
      const rlEmail = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'verify_login_otp_email',
        scopeKey: cleanEmail,
        maxHits: 8,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:verifyLoginOtp',
        message: 'تم تقييد التحقق لهذا الحساب مؤقتاً لحمايته.'
      });
      if (rlEmail.limited) throw Object.assign(fail(429, rlEmail.error), { code: 'RATE_LIMITED' });
    }
    const otpRows = await sql`
      UPDATE email_verifications SET attempts = attempts + 1
      WHERE id = (
        SELECT id FROM email_verifications
        WHERE lower(email) = ${cleanEmail} AND verified = false AND expires_at > NOW()
        ORDER BY id DESC LIMIT 1
      ) AND attempts < 8
      RETURNING id, code
    `.catch(() => []);
    if (!otpRows?.[0] || !safeOtpMatch(otpRows[0].code, cleanCode)) {
      throw fail(401, 'كود الدخول غير صحيح أو انتهت صلاحيته.');
    }
    const userRows = await sql`SELECT * FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    const row = userRows?.[0];
    if (!row) throw fail(401, 'كود الدخول غير صحيح أو انتهت صلاحيته.');
    await sql`UPDATE email_verifications SET verified=true WHERE id=${otpRows[0].id}`.catch(() => {});
    await sql`UPDATE users SET email_verified=true, failed_login_attempts=0, locked_until=NULL, updated_at=NOW() WHERE id=${row.id}`.catch(() => {});
    if (row.totp_enabled) {
      await issueSession(req, res, row.id, sql, false);
      return {
        success: false,
        requiresTotp: true,
        totpEnabled: true,
        code: 'TOTP_REQUIRED',
        error: 'أدخل كود تطبيق المصادقة لإكمال الدخول.'
      };
    }
    await issueSession(req, res, row.id, sql, true);
    return { success: true, user: publicUser(row) };
  }

  if (method === 'authenticateUser') {
    const [email, password] = args;
    if (typeof email !== 'string' || typeof password !== 'string' || password.length > 512) throw fail(400, 'بيانات الدخول غير صالحة.');
    const cleanEmail = email.trim().toLowerCase();
    if (!deps?.skipBotId) {
      const botCheck = await verifyBotIdIfActive(req, 'basic', deps);
      if (botCheck.blocked) {
        await recordSystemError(sql, {
          severity: 'warn',
          source: 'security.botBlocked',
          message: 'Blocked automated request at login',
          context: { path: '/api/store:authenticateUser', ipMasked: maskClientIp(extractClientIp(req)) },
          alertAdmin: false,
          dispatchWorkflow: false,
          dedupeKey: `botblocked:signin:${maskClientIp(extractClientIp(req))}`,
          dedupeWindowSeconds: 3600
        }).catch(() => {});
        throw Object.assign(fail(403, 'تم رصد طلب آلي غير مصرح به في تسجيل الدخول.'), { code: 'BOT_BLOCKED' });
      }
    }
    if (!deps?.skipRateLimit) {
      const rlIp = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'signin_ip',
        maxHits: 10,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:authenticateUser',
        message: 'تم تجاوز الحد المسموح لمحاولات تسجيل الدخول من هذا الجهاز. انتظر 15 دقيقة ثم حاول مجدداً.'
      });
      if (rlIp.limited) {
        await recordSystemError(sql, {
          severity: 'security',
          source: 'auth.bruteForceBlocked',
          message: 'Repeated sign-in attempts rate-limited by IP',
          context: { ipMasked: maskClientIp(extractClientIp(req)) },
          alertAdmin: true,
          dispatchWorkflow: false,
          dedupeKey: `bruteforce:ip:${maskClientIp(extractClientIp(req))}`,
          dedupeWindowSeconds: 3600
        }).catch(() => {});
        throw Object.assign(fail(429, rlIp.error), { code: 'RATE_LIMITED' });
      }
      const rlEmail = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'signin_email',
        scopeKey: cleanEmail,
        maxHits: 8,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:authenticateUser',
        message: 'تم تقييد محاولات الدخول لهذا الحساب مؤقتاً لحمايته. انتظر 15 دقيقة.'
      });
      if (rlEmail.limited) {
        await recordSystemError(sql, {
          severity: 'security',
          source: 'auth.bruteForceBlocked',
          message: 'Repeated sign-in attempts rate-limited for account',
          context: { emailDomain: cleanEmail.split('@')[1] || '' },
          alertAdmin: true,
          dispatchWorkflow: false,
          dedupeKey: `bruteforce:email:${cleanEmail.split('@')[1] || 'unknown'}`,
          dedupeWindowSeconds: 3600
        }).catch(() => {});
        throw Object.assign(fail(429, rlEmail.error), { code: 'RATE_LIMITED' });
      }
    }
    const rows = await sql`SELECT * FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    const row = rows[0];
    if (row?.locked_until && new Date(row.locked_until).getTime() > Date.now()) {
      throw Object.assign(
        fail(429, 'تم إيقاف الحساب مؤقتاً لكثرة محاولات الدخول الخاطئة. حاول بعد 15 دقيقة أو أعد تعيين كلمة المرور.'),
        { code: 'ACCOUNT_LOCKED' }
      );
    }
    if (!row || !passwordMatches(password, row.password_hash)) {
      if (row?.id) {
        const nextFails = Number(row.failed_login_attempts || 0) + 1;
        await sql`
          UPDATE users
          SET failed_login_attempts = ${nextFails},
              locked_until = CASE WHEN ${nextFails} >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE NULL END,
              updated_at = NOW()
          WHERE id = ${row.id}
        `.catch(() => {});
      }
      throw fail(401, 'البريد الإلكتروني أو كلمة المرور غير صحيحة.');
    }
    await sql`UPDATE users SET failed_login_attempts=0, locked_until=NULL WHERE id=${row.id}`.catch(() => {});
    if (!deps?.skipRateLimit) {
      await resetRateLimitBucket(sql, { bucket: 'signin_ip', ip: extractClientIp(req) }).catch(() => {});
      await resetRateLimitBucket(sql, { bucket: 'signin_email', scopeKey: cleanEmail }).catch(() => {});
    }
    if (!row.password_hash.startsWith('scrypt$')) {
      await sql`UPDATE users SET password_hash=${passwordHash(password)} WHERE id=${row.id}`;
    }
    const isPrivilegedAccount =
      row.role === 'admin' ||
      cleanEmail === OWNER_EMAIL ||
      (Array.isArray(row.admin_permissions) && row.admin_permissions.length > 0);
    let emailOtpSent = false;
    if (isPrivilegedAccount) {
      const settings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
      const otpRes = await issueAndSendLoginEmailOtp({
        sql,
        req,
        email: row.email || cleanEmail,
        name: row.name,
        purpose: 'admin_login',
        settings,
        sendEmailFn: deps?.sendEmail
      }).catch(() => ({ sent: false }));
      emailOtpSent = Boolean(otpRes?.sent);
    }
    const requireSecondFactor = Boolean(row.totp_enabled) || emailOtpSent;
    await issueSession(req, res, row.id, sql, !requireSecondFactor);
    if (requireSecondFactor) {
      return {
        success: false,
        requiresTotp: true,
        requiresEmailOtp: emailOtpSent,
        emailOtpSent,
        totpEnabled: Boolean(row.totp_enabled),
        maskedEmail: maskEmailAddress(row.email || cleanEmail),
        code: row.totp_enabled ? 'TOTP_REQUIRED' : 'EMAIL_OTP_REQUIRED',
        error: emailOtpSent
          ? 'تم إرسال كود تحقق مكون من 6 أرقام إلى بريدك الإلكتروني لإكمال دخول الإدارة.'
          : 'أدخل كود تطبيق المصادقة لإكمال الدخول.'
      };
    }
    return { success: true, user: publicUser(row) };
  }

  if (method === 'registerCustomer') {
    const [name, email, phone, password, prefs] = args;
    const cleanEmail = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw fail(400, 'أدخل بريداً إلكترونياً صالحاً.');
    }
    const pwCheck = validateStrongPassword(password);
    if (!pwCheck.valid) {
      throw fail(400, pwCheck.error || 'كلمة المرور ضعيفة.');
    }
    const ageConfirmed = prefs && typeof prefs === 'object' && 'ageConfirmed' in prefs ? Boolean(prefs.ageConfirmed) : true;
    if (!ageConfirmed) {
      throw fail(400, 'يجب تأكيد أن عمرك 18 عاماً أو أكثر أو وجود موافقة ولي الأمر.');
    }
    const marketingOptIn = Boolean(prefs && typeof prefs === 'object' && prefs.marketingOptIn === true);
    if (!deps?.skipBotId) {
      const botCheck = await verifyBotIdIfActive(req, 'basic', deps);
      if (botCheck.blocked) throw Object.assign(fail(403, 'تم حظر التسجيل الآلي بواسطة نظام الحماية.'), { code: 'BOT_BLOCKED' });
    }
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'register_ip',
        maxHits: 6,
        windowSeconds: 1800,
        blockSeconds: 1800,
        path: '/api/store:registerCustomer',
        message: 'تم تجاوز حد إنشاء الحسابات المسموح به. انتظر 30 دقيقة ثم حاول مجدداً.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const existing = await sql`SELECT id FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    if (existing.length) throw fail(409, 'هذا البريد الإلكتروني مسجل بالفعل. قم بتسجيل الدخول.');
    const userId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const safeName = sanitizeText(String(name || 'عميل قمر للعطور'), 150) || 'عميل قمر للعطور';
    let rows: any[];
    try {
      rows = await sql`
        INSERT INTO users (id, name, email, phone, password_hash, role, admin_permissions, provider, email_verified, marketing_opt_in, age_confirmed)
        VALUES (${userId}, ${safeName}, ${cleanEmail}, ${normalizePhone(String(phone || ''))}, ${passwordHash(password)}, 'customer', '[]'::jsonb, 'email', false, ${marketingOptIn}, ${ageConfirmed})
        RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions
      `;
    } catch {
      rows = await sql`
        INSERT INTO users (id, name, email, phone, password_hash, role, admin_permissions, provider, email_verified)
        VALUES (${userId}, ${safeName}, ${cleanEmail}, ${normalizePhone(String(phone || ''))}, ${passwordHash(password)}, 'customer', '[]'::jsonb, 'email', false)
        RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions
      `;
    }
    await store.recordConsentChoice?.({
      userId,
      email: cleanEmail,
      essential: true,
      marketing: marketingOptIn,
      ageConfirmed,
      ipMasked: maskClientIp(extractClientIp(req))
    }).catch(() => {});
    await issueSession(req, res, rows[0].id, sql, true);
    return { success: true, user: publicUser(rows[0]) };
  }

  if (method === 'getUserAccess') {
    if (!user || user.id !== args[0]) return { success: true, exists: false };
    return { success: true, exists: true, role: user.role, admin_permissions: user.admin_permissions };
  }

  if (method === 'updateUserAccess' || method === 'updateUserRole') {
    if (!isFullAdmin(user)) throw forbidden();
    const [id, input] = args;
    const access = method === 'updateUserRole' ? { role: input, permissions: [] } : input;
    if (typeof id !== 'string' || !access || !['admin', 'customer'].includes(access.role) || !Array.isArray(access.permissions)) {
      throw fail(400, 'حدد نوع الحساب والأقسام المسموح بها.');
    }
    if (id === user.id) throw fail(400, 'لا يمكنك تغيير صلاحيات حسابك الحالي.');
    const permissions = normalizePermissions(access.permissions);
    if (permissions.length !== new Set(access.permissions).size) throw fail(400, 'قائمة الصلاحيات تحتوي على قسم غير معروف.');
    const rows = await sql`
      UPDATE users SET role=${access.role}, admin_permissions=${JSON.stringify(access.role === 'admin' ? [] : permissions)}::jsonb, updated_at=NOW()
      WHERE id=${id} AND lower(email)<>${OWNER_EMAIL} RETURNING *
    `;
    if (!rows[0]) throw fail(400, 'الحساب غير موجود أو هو حساب المالك المحمي.');
    if (!deps) await logAudit({ actorId: user.id, actorName: user.name, action: 'USER_ACCESS_CHANGED', entity: 'user', entityId: id, after: { role: access.role, permissions } });
    return { success: true, user: publicUser(rows[0]) };
  }

  if (policies[method] && !hasAny(user, policies[method])) throw forbidden();

  if (['setupTotp', 'confirmTotp', 'disableTotp'].includes(method)) {
    if (!user || user.id !== args[0] || (!isFullAdmin(user) && !canAccessSection(user, 'security'))) throw forbidden();
    const rows = await sql`SELECT totp_enabled, totp_secret, totp_pending_secret FROM users WHERE id=${user.id}`;
    const row = rows[0];
    if (method === 'setupTotp') {
      if (row.totp_enabled) throw fail(400, 'عطّل المصادقة الحالية أولاً.');
      const secret = generateTotpSecret();
      await sql`UPDATE users SET totp_pending_secret=${secret} WHERE id=${user.id}`;
      return { success: true, secret, otpauthUrl: totpAuthUrl(secret, user.email) };
    }
    if (method === 'confirmTotp') {
      if (!verifyTotpCode(row.totp_pending_secret, args[1])) throw fail(400, 'كود التفعيل غير صحيح.');
      await sql`UPDATE users SET totp_secret=totp_pending_secret, totp_pending_secret=NULL, totp_enabled=true WHERE id=${user.id}`;
      await sql`DELETE FROM app_sessions WHERE user_id=${user.id}`;
      await issueSession(req, res, user.id, sql);
    } else {
      if (!verifyTotpCode(row.totp_secret, args[1])) throw fail(400, 'كود المصادقة غير صحيح.');
      await sql`UPDATE users SET totp_secret=NULL, totp_pending_secret=NULL, totp_enabled=false WHERE id=${user.id}`;
    }
    return { success: true };
  }

  if (method === 'getProducts') {
    const params = { ...(args[0] || {}) };
    const privileged = hasAny(user, productSections);
    params.includeHidden = privileged && params.includeHidden === true;
    const maxAllowed = privileged ? 500 : 100;
    params.limit = Math.max(1, Math.min(maxAllowed, Number(params.limit) || 50));
    params.offset = Math.max(0, Number(params.offset) || 0);
    const result = await store.getProducts(params);
    return { ...result, products: result.products.map((p: any) => safeProduct(p, privileged)) };
  }

  if (method === 'getCollections') return store.getCollections();
  if (method === 'getStoreSettings') return safeSettings(await store.getStoreSettings());
  if (method === 'getFragranceNotes') return store.getFragranceNotes();

  if (method === 'getOrders') {
    if (hasAny(user, orderSections)) return store.getOrders();
    if (!user) return [];
    const rows = user.email_verified !== false
      ? await sql`SELECT * FROM orders WHERE customer_id=${user.id} OR lower(customer_email)=${user.email.toLowerCase()} ORDER BY created_at DESC LIMIT 100`
      : await sql`SELECT * FROM orders WHERE customer_id=${user.id} ORDER BY created_at DESC LIMIT 100`;
    return rows.map(mapRowToOrder);
  }

  if (method === 'updateStoreSettings') {
    const current = (await store.getStoreSettings().catch(() => null)) || {};
    const incoming = args[0] && typeof args[0] === 'object' ? { ...args[0] } : {};
    delete incoming.payment_gateway_public;
    delete incoming.free_shipping_threshold;
    const nextShippingFee =
      incoming.shipping_fee !== undefined && Number.isFinite(Number(incoming.shipping_fee))
        ? Math.max(0, Math.round(Number(incoming.shipping_fee) * 100) / 100)
        : current.shipping_fee;
    const nextGovRates =
      incoming.governorate_shipping_rates !== undefined
        ? normalizeGovernorateShippingRates(incoming.governorate_shipping_rates)
        : current.governorate_shipping_rates;
    const nextCustomGovs =
      incoming.custom_governorates !== undefined
        ? normalizeCustomGovernorates(incoming.custom_governorates)
        : current.custom_governorates;
    const nextShippingRules =
      incoming.governorate_shipping_rules !== undefined
        ? normalizeShippingConditionRules(incoming.governorate_shipping_rules)
        : current.governorate_shipping_rules;
    const nextStoreMapsUrl =
      incoming.store_maps_url !== undefined
        ? sanitizeGoogleMapsUrl(incoming.store_maps_url)
        : current.store_maps_url;
    const nextBundleOffers =
      incoming.bundle_offers !== undefined
        ? normalizeBundleOffers(incoming.bundle_offers)
        : normalizeBundleOffers(current.bundle_offers);
    // Keep server-side CRM and payment gateway secrets intact unless updated via their dedicated admin actions
    const merged = {
      ...incoming,
      store_maps_url: nextStoreMapsUrl,
      shipping_fee: nextShippingFee,
      governorate_shipping_rates: nextGovRates,
      custom_governorates: nextCustomGovs,
      governorate_shipping_rules: nextShippingRules,
      bundle_offers: nextBundleOffers,
      whatsapp_auto_triggers: incoming.whatsapp_auto_triggers ?? current.whatsapp_auto_triggers,
      policy_pages: incoming.policy_pages ?? current.policy_pages,
      meta_feed_token: current.meta_feed_token,
      whatsapp_automation_url: current.whatsapp_automation_url,
      whatsapp_automation_email: current.whatsapp_automation_email,
      whatsapp_automation_pass: current.whatsapp_automation_pass,
      email_provider: current.email_provider,
      email_from_name: current.email_from_name,
      email_from_address: current.email_from_address,
      smtp_host: current.smtp_host,
      smtp_port: current.smtp_port,
      smtp_secure: current.smtp_secure,
      smtp_user: current.smtp_user,
      smtp_pass: current.smtp_pass,
      resend_api_key: current.resend_api_key,
      admin_alert_email: incoming.admin_alert_email ?? current.admin_alert_email,
      email_mirror_admin_whatsapp: incoming.email_mirror_admin_whatsapp ?? current.email_mirror_admin_whatsapp,
      payment_gateway_provider: current.payment_gateway_provider,
      payment_gateway_mode: current.payment_gateway_mode,
      payment_gateway_merchant_id: current.payment_gateway_merchant_id,
      payment_gateway_api_key: current.payment_gateway_api_key,
      payment_gateway_secret_key: current.payment_gateway_secret_key,
      payment_gateway_public_key: current.payment_gateway_public_key,
      payment_gateway_hmac_secret: current.payment_gateway_hmac_secret,
      payment_gateway_card_integration_id: current.payment_gateway_card_integration_id,
      payment_gateway_wallet_integration_id: current.payment_gateway_wallet_integration_id,
      payment_gateway_instapay_integration_id: current.payment_gateway_instapay_integration_id,
      payment_gateway_enable_card: current.payment_gateway_enable_card,
      payment_gateway_enable_wallet: current.payment_gateway_enable_wallet,
      payment_gateway_enable_instapay: current.payment_gateway_enable_instapay
    };
    return store.updateStoreSettings(merged);
  }

  if (method === 'saveBundleOffers') {
    if (!Array.isArray(args[0])) throw fail(400, 'قائمة العروض غير صالحة.');
    const current = (await store.getStoreSettings().catch(() => null)) || {};
    const beforeOffers = normalizeBundleOffers(current.bundle_offers);
    const nextOffers = normalizeBundleOffers(args[0]);
    const merged = {
      ...current,
      bundle_offers: nextOffers
    };
    const result = await store.updateStoreSettings(merged);
    if (result && result.success === false) {
      throw fail(500, result.error || 'تعذر حفظ العروض.');
    }
    if (!deps) {
      await logAudit({
        actorId: user?.id,
        actorName: user?.name,
        action: 'BUNDLE_OFFERS_UPDATED',
        entity: 'settings',
        entityId: 'bundle_offers',
        before: { count: beforeOffers.length, active: beforeOffers.filter(o => o.enabled).length },
        after: { count: nextOffers.length, active: nextOffers.filter(o => o.enabled).length }
      });
    }
    return { success: true, bundle_offers: nextOffers };
  }

  if (method === 'getAllUsers') {
    const rows = await store.getAllUsers();
    return rows.map((u: any) => ({
      ...publicUser(u),
      last_seen_at: u.last_seen_at || null,
      last_activity_at: u.last_activity_at || u.last_seen_at || u.updated_at || u.created_at,
      orders_count: Number(u.orders_count || 0),
      completed_orders_count: Number(u.completed_orders_count || 0),
      total_spent: Number(u.total_spent || 0),
      cart_items_count: Number(u.cart_items_count || 0),
      cart_subtotal: Number(u.cart_subtotal || 0),
      views_count: Number(u.views_count || 0),
      source_channel: u.source_channel || null,
      source_label: u.source_label || null,
      utm_campaign: u.utm_campaign || null,
      device_type: u.device_type || null
    }));
  }

  if (method === 'getUserInsights') {
    const userId = String(args[0] || '').trim();
    if (!userId) throw fail(400, 'معرف الحساب مطلوب.');
    return store.getUserInsights(userId);
  }

  if (method === 'getGuestVisitors') {
    return store.getGuestVisitors(args[0]);
  }

  if (method === 'getGuestInsights') {
    const sid = String(args[0] || '').trim();
    if (!sid) throw fail(400, 'معرف الجلسة مطلوب.');
    return store.getGuestInsights(sid);
  }

  if (method === 'deleteGuestVisitor') {
    if (!isFullAdmin(user)) throw forbidden();
    const sid = String(args[0] || '').trim();
    if (!sid) throw fail(400, 'معرف الجلسة مطلوب.');
    return store.deleteGuestVisitor(sid);
  }

  if (method === 'getRecentlyViewedProductIds') {
    return store.getRecentlyViewedProductIds(String(args[0] || ''), user?.id);
  }

  if (method === 'adminCreateUser') {
    if (!isFullAdmin(user)) throw forbidden();
    const input = args[0] || {};
    const name = String(input.name || '').trim().slice(0, 150);
    const cleanEmail = String(input.email || '').trim().toLowerCase();
    const phone = normalizePhone(String(input.phone || ''));
    const password = String(input.password || '');
    const role = input.role === 'admin' ? 'admin' : 'customer';
    const permissions = role === 'admin' ? [] : normalizePermissions(input.permissions);
    if (!name || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail) || password.length < 6 || password.length > 512) {
      throw fail(400, 'أدخل الاسم وبريد إلكتروني صحيح وكلمة مرور لا تقل عن 6 أحرف.');
    }
    const existing = await sql`SELECT id FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`;
    if (existing.length) throw fail(409, 'هذا البريد الإلكتروني مسجل بالفعل.');
    const newId = `usr-${Date.now()}-${randomBytes(4).toString('hex')}`;
    const rows = await sql`
      INSERT INTO users (id, name, email, phone, password_hash, role, admin_permissions, provider, email_verified)
      VALUES (${newId}, ${name}, ${cleanEmail}, ${phone}, ${passwordHash(password)}, ${role}, ${JSON.stringify(permissions)}::jsonb, 'email', true)
      RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, updated_at, admin_permissions
    `;
    if (!deps) {
      await logAudit({ actorId: user.id, actorName: user.name, action: 'USER_CREATED', entity: 'user', entityId: newId, after: { email: cleanEmail, role, permissions } });
    }
    return { success: true, user: publicUser(rows[0]) };
  }

  if (method === 'logWishlistEvent') {
    if (!user) throw forbidden();
    return store.logWishlistEvent(user.id, String(args[1] || '').slice(0, 120));
  }

  if (['findOrCreateSupportTicket', 'createSupportTicket', 'getSupportTicket', 'replySupportTicket', 'rateSupportTicket'].includes(method)) {
    const staff = canAccessSection(user, 'support');
    let token = (req.headers?.cookie || '').split(';').map((x: string) => x.trim()).find((x: string) => x.startsWith('qamar_support='))?.slice(14);
    if (!/^[a-f0-9]{64}$/.test(token || '')) {
      token = randomBytes(32).toString('hex');
      const secure = process.env.NODE_ENV === 'production' || req.headers?.['x-forwarded-proto'] === 'https';
      res.setHeader('Set-Cookie', `qamar_support=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure ? '; Secure' : ''}`);
    }
    const accessHash = createHash('sha256').update(token).digest('hex');
    if (method === 'findOrCreateSupportTicket' || method === 'createSupportTicket') {
      if (!deps?.skipRateLimit) {
        const rlSup = await enforceRateLimitOr429(req, res, sql, {
          bucket: 'support_ticket_ip',
          maxHits: 10,
          windowSeconds: 900,
          blockSeconds: 900,
          path: '/api/store:supportTicket'
        });
        if (rlSup.limited) throw Object.assign(fail(429, rlSup.error), { code: 'RATE_LIMITED' });
      }
      const phone = normalizePhone(String(args[0] || ''));
      if (phone.length !== 11) throw fail(400, 'أدخل رقم هاتف مصري صحيح.');
      const existing = await sql`SELECT * FROM support_tickets WHERE access_hash=${accessHash} AND customer_phone=${phone} AND status IN ('open','pending','escalated') ORDER BY created_at DESC LIMIT 1`;
      let ticket = existing[0];
      if (!ticket) {
        const id = 'ticket-' + randomBytes(16).toString('hex');
        const rows = await sql`INSERT INTO support_tickets(id,customer_phone,customer_name,subject,access_hash) VALUES(${id},${phone},${String(user?.name || args[2] || '').slice(0, 150)},${String(args[3] || 'استفسار عميل').slice(0, 200)},${accessHash}) RETURNING *`;
        ticket = rows[0];
      }
      if (method === 'createSupportTicket' && typeof args[1] === 'string' && args[1].trim()) {
        await store.replySupportTicket(ticket.id, 'customer', args[1].slice(0, 5000), user ? { id: user.id, name: user.name } : undefined);
      }
      return method === 'createSupportTicket' ? { success: true, ticket } : ticket;
    }
    if (!staff || method === 'rateSupportTicket' || (method === 'replySupportTicket' && args[1] !== 'staff')) {
      const rows = await sql`SELECT id FROM support_tickets WHERE id=${args[0]} AND access_hash=${accessHash}`;
      if (!rows.length) throw forbidden();
    }
    if (method === 'replySupportTicket') return store.replySupportTicket(args[0], staff && args[1] === 'staff' ? 'staff' : 'customer', String(args[2] || '').slice(0, 5000), user ? { id: user.id, name: user.name } : undefined);
    if (method === 'rateSupportTicket') return store.rateSupportTicket(args[0], args[1], String(args[2] || '').slice(0, 2000));
    const result = await store.getSupportTicket(args[0]);
    if (result && !staff) { delete result.ticket.access_hash; delete result.ticket.assigned_to; delete result.ticket.escalation_reason; }
    return result;
  }

  if (method === 'updateUserProfile') {
    if (!user || user.id !== args[0]) throw forbidden();
    const data = { ...(args[1] || {}) };
    if (data.email && data.email.trim().toLowerCase() !== user.email.toLowerCase()) throw fail(400, 'لا يمكن تغيير البريد الإلكتروني مباشرة.');
    if (data.phone !== undefined) data.phone = normalizePhone(String(data.phone || ''));
    if (data.name !== undefined && !String(data.name || '').trim()) throw fail(400, 'الاسم مطلوب.');
    delete data.email; delete data.role; delete data.admin_permissions;
    const result = await store.updateUserProfile(user.id, data);
    return { ...result, user: result.user ? { ...publicUser(result.user), admin_permissions: user.admin_permissions } : undefined };
  }

  if (method === 'updateUserEmail') {
    if (!user || user.id !== args[0]) throw forbidden();
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'update_email_user',
        scopeKey: user.id,
        maxHits: 6,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:updateUserEmail'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    if (user.email.toLowerCase() === OWNER_EMAIL) throw fail(400, 'لا يمكن تغيير بريد المالك المحمي من هنا.');
    const nextEmail = String(args[1] || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(nextEmail)) throw fail(400, 'أدخل بريداً إلكترونياً صالحاً.');
    if (nextEmail === user.email.toLowerCase()) return { success: true, user };
    const conflict = await sql`SELECT id FROM users WHERE lower(email)=${nextEmail} AND id<>${user.id} LIMIT 1`;
    if (conflict.length) throw fail(409, 'هذا البريد الإلكتروني مستخدم لحساب آخر بالفعل.');
    const orderConflict = await sql`SELECT id FROM orders WHERE lower(customer_email)=${nextEmail} LIMIT 1`.catch(() => []);
    if (orderConflict.length) throw fail(403, 'هذا البريد مرتبط بطلبات قائمة ولا يمكن تعيينه بدون تحقق الملكية.');
    const rows = await sql`
      UPDATE users SET email=${nextEmail}, email_verified=false, updated_at=NOW()
      WHERE id=${user.id} AND lower(email)<>${OWNER_EMAIL}
      RETURNING id, name, email, phone, avatar, role, provider, email_verified, addresses, created_at, admin_permissions;
    `;
    return rows[0] ? { success: true, user: publicUser(rows[0]) } : { success: false, error: 'تعذر تحديث البريد.' };
  }

  if (method === 'changePassword') {
    if (!user || user.id !== args[0]) throw forbidden();
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'change_password_user',
        scopeKey: user.id,
        maxHits: 8,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:changePassword'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const [, oldPass, newPass] = args;
    const pwCheck = validateStrongPassword(newPass);
    if (!pwCheck.valid) throw fail(400, pwCheck.error || 'كلمة المرور ضعيفة.');
    const rows = await sql`SELECT password_hash FROM users WHERE id=${user.id}`;
    const existingHash = rows[0]?.password_hash || '';
    if (existingHash && !passwordMatches(oldPass, existingHash)) throw fail(400, 'كلمة المرور الحالية غير صحيحة.');
    await sql`UPDATE users SET password_hash=${passwordHash(newPass)}, token_version=COALESCE(token_version,1)+1, password_changed_at=NOW(), updated_at=NOW() WHERE id=${user.id}`;
    await revokeAllUserSessions(user.id, sql);
    if (sessionToken(req)) {
      await issueSession(req, res, user.id, sql, true);
    }
    return { success: true, sessionsRevoked: true };
  }

  if (method === 'logoutAllDevices') {
    if (!user) throw forbidden();
    await revokeAllUserSessions(user.id, sql);
    await endSession(req, res, sql);
    return { success: true };
  }

  if (method === 'getActiveSessions') {
    if (!user) throw forbidden();
    const sessions = await listUserSessions(req, user.id, sql);
    return { success: true, sessions };
  }

  if (method === 'revokeSession') {
    if (!user) throw forbidden();
    const prefix = String(args[0] || '').trim();
    if (!/^[a-f0-9]{12}$/.test(prefix)) throw fail(400, 'معرّف الجلسة غير صالح.');
    await sql`DELETE FROM app_sessions WHERE user_id=${user.id} AND LEFT(token_hash, 12)=${prefix}`;
    return { success: true };
  }

  if (method === 'requestPasswordReset') {
    const cleanEmail = String(args[0] || '').trim().toLowerCase();
    if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      throw fail(400, 'أدخل بريداً إلكترونياً صالحاً.');
    }
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'pw_reset_ip',
        maxHits: 5,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:requestPasswordReset',
        message: 'تم إرسال طلبات استعادة كثيرة مؤقتاً. انتظر 15 دقيقة.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const uRows = await sql`SELECT id, name, email FROM users WHERE lower(email)=${cleanEmail} LIMIT 1`.catch(() => []);
    const found = uRows?.[0];
    if (found?.id) {
      const rawToken = randomBytes(32).toString('hex');
      const tokenHash = createHash('sha256').update(rawToken).digest('hex');
      const id = `pwr-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      const ipMasked = maskClientIp(extractClientIp(req));
      await sql`UPDATE password_resets SET used_at = NOW() WHERE user_id = ${found.id} AND used_at IS NULL`.catch(() => {});
      await sql`
        INSERT INTO password_resets (id, user_id, token_hash, expires_at, created_ip)
        VALUES (${id}, ${found.id}, ${tokenHash}, NOW() + INTERVAL '15 minutes', ${ipMasked})
      `;
      const originUrl = resolveRequestOrigin(req) || 'https://qamar-fragrances.com';
      const resetUrl = `${originUrl.replace(/\/$/, '')}/ar/reset-password?token=${rawToken}`;
      const settings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
      const mail = buildPasswordResetEmail({
        resetUrl,
        recipientName: found.name,
        recipientEmail: found.email,
        expiresMinutes: 15
      });
      if (deps?.sendEmail) {
        await deps.sendEmail({ to: found.email, ...mail, settings });
      } else {
        await enqueueBackgroundJob(sql, 'customer_email', { to: found.email, ...mail, settings });
      }
    }
    return {
      success: true,
      message: 'إذا كان هذا البريد مسجلاً لدينا، فستصلك رسالة خلال لحظات تحتوي على رابط لإعادة تعيين كلمة المرور صالح لمدة 15 دقيقة.'
    };
  }

  if (method === 'resetPassword') {
    const [rawToken, newPass] = args;
    const token = String(rawToken || '').trim();
    if (!/^[a-f0-9]{64}$/.test(token)) {
      throw fail(400, 'رابط إعادة التعيين غير صالح أو منتهي الصلاحية.');
    }
    const pwCheck = validateStrongPassword(newPass);
    if (!pwCheck.valid) throw fail(400, pwCheck.error || 'كلمة المرور ضعيفة.');
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'pw_reset_confirm_ip',
        maxHits: 10,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:resetPassword'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const tokenHash = createHash('sha256').update(token).digest('hex');
    const claimed = await sql`
      UPDATE password_resets
      SET used_at = NOW()
      WHERE token_hash = ${tokenHash} AND used_at IS NULL AND expires_at > NOW()
      RETURNING id, user_id
    `.catch(() => []);
    const resetRow = claimed?.[0];
    if (!resetRow?.user_id) {
      throw fail(400, 'انتهت صلاحية رابط إعادة تعيين كلمة المرور أو تم استخدامه بالفعل.');
    }
    await sql`
      UPDATE users
      SET password_hash = ${passwordHash(newPass)},
          token_version = COALESCE(token_version, 1) + 1,
          failed_login_attempts = 0,
          locked_until = NULL,
          password_changed_at = NOW(),
          updated_at = NOW()
      WHERE id = ${resetRow.user_id}
    `;
    await revokeAllUserSessions(resetRow.user_id, sql);
    return { success: true, message: 'تم تغيير كلمة المرور وإغلاق كل الجلسات القديمة بنجاح. يمكنك تسجيل الدخول الآن.' };
  }

  if (method === 'exportMyData') {
    if (!user) throw forbidden();
    return store.exportUserPersonalData(user.id);
  }

  if (method === 'updatePrivacyPreferences') {
    if (!user) throw forbidden();
    const resPrefs = await store.updateUserPrivacyPrefs(user.id, args[0] || {});
    await store.recordConsentChoice?.({
      userId: user.id,
      email: user.email,
      essential: true,
      marketing: args[0]?.marketingOptIn,
      aiTrainingOptOut: args[0]?.aiTrainingOptOut,
      ipMasked: maskClientIp(extractClientIp(req))
    }).catch(() => {});
    return resPrefs;
  }

  if (method === 'recordConsent') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'consent_ip',
        maxHits: 30,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/store:recordConsent'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const c = args[0] || {};
    return store.recordConsentChoice({
      userId: user?.id,
      sessionId: c.sessionId,
      email: user?.email || c.email,
      essential: true,
      analytics: Boolean(c.analytics),
      marketing: Boolean(c.marketing),
      aiTrainingOptOut: c.aiTrainingOptOut !== false,
      ageConfirmed: Boolean(c.ageConfirmed),
      ipMasked: maskClientIp(extractClientIp(req))
    });
  }

  if (method === 'unsubscribeMarketing') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'unsub_ip',
        maxHits: 12,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:unsubscribeMarketing'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    return store.unsubscribeMarketing(String(args[0] || ''), String(args[1] || ''));
  }

  if (method === 'submitBreachReport') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'breach_report_ip',
        maxHits: 5,
        windowSeconds: 3600,
        blockSeconds: 3600,
        path: '/api/store:submitBreachReport'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const data = args[0] && typeof args[0] === 'object' ? args[0] : {};
    return store.submitBreachReport({
      reporterName: data.reporterName || user?.name,
      reporterEmail: data.reporterEmail || user?.email,
      reporterPhone: data.reporterPhone || user?.phone,
      userId: user?.id,
      summary: data.summary || '',
      severity: data.severity || 'high'
    });
  }

  if (method === 'recordRumMetric') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'rum_ip',
        maxHits: 120,
        windowSeconds: 60,
        blockSeconds: 60,
        path: '/api/store:recordRumMetric'
      });
      if (rl.limited) return { success: false };
    }
    return store.recordRumMetric(args[0] || {});
  }

  if (method === 'deleteUser') {
    if (!user || (!isFullAdmin(user) && user.id !== args[0])) throw forbidden();
    const rows = await sql`DELETE FROM users WHERE id=${args[0]} AND lower(email)<>${OWNER_EMAIL} RETURNING id, email, name`;
    if (!rows.length) return { success: false, error: 'لا يمكن حذف حساب المالك المحمي أو الحساب غير موجود.' };
    await store.scrubUserPersonalData?.(args[0], rows[0]?.email).catch(() => {});
    if (user.id === args[0]) {
      await endSession(req, res, sql).catch(() => {});
    } else if (!deps) {
      await logAudit({ actorId: user.id, actorName: user.name, action: 'USER_DELETED', entity: 'user', entityId: args[0], before: { email: rows[0]?.email, name: rows[0]?.name } });
    }
    return { success: true };
  }

  if (method === 'cancelOrder') {
    if (!user) throw forbidden();
    if (!canAccessSection(user, 'orders')) {
      const rows = await sql`SELECT customer_id, customer_email, status FROM orders WHERE id=${args[0]} OR order_number=${args[0]} LIMIT 1`;
      const ordRow = rows[0];
      const isOwner = Boolean(
        ordRow &&
        (
          (user.id && ordRow.customer_id && String(ordRow.customer_id) === String(user.id)) ||
          (user.email_verified !== false && ordRow.customer_email && ordRow.customer_email.toLowerCase() === user.email.toLowerCase())
        )
      );
      if (!isOwner || !['pending', 'confirmed'].includes(ordRow.status)) throw forbidden();
    }
    return cancelStoredOrder(sql, args[0], String(args[1] || '').slice(0, 1000), canAccessSection(user, 'orders') ? 'admin' : 'customer_whatsapp');
  }

  if (method === 'updateOrderState') {
    const changes = args[1] || {};
    const statuses = ['pending', 'confirmed', 'processing', 'shipped', 'out_for_delivery', 'delivered', 'cancelled'];
    if (changes.order_status && !statuses.includes(changes.order_status)) throw fail(400, 'حالة الطلب غير صالحة.');
    if (changes.payment_status && !['unpaid', 'paid', 'verified'].includes(changes.payment_status)) throw fail(400, 'حالة الدفع غير صالحة.');
    if (changes.order_status === 'cancelled') return cancelStoredOrder(sql, args[0], 'إلغاء من لوحة الإدارة', 'admin');
    await sql`UPDATE orders SET status=COALESCE(${changes.order_status || null},status), payment_status=COALESCE(${changes.payment_status || null},payment_status), updated_at=NOW() WHERE id=${args[0]}`;
    if (!deps || deps.dispatchWhatsApp) {
      try {
        const typeMap: Record<string, any> = {
          confirmed: 'order_confirmed',
          processing: 'processing',
          shipped: 'shipped',
          out_for_delivery: 'out_for_delivery',
          delivered: 'delivered',
          cancelled: 'cancelled'
        };
        const waType = changes.payment_status === 'verified' ? 'payment_verified' : typeMap[changes.order_status];
        if (waType) {
          const rows = await sql`SELECT * FROM orders WHERE id=${args[0]} LIMIT 1`;
          if (rows[0]) {
            const ord = mapRowToOrder(rows[0]);
            const settings = await store.getStoreSettings().catch(() => ({}));
            const crm = resolveCrmConfig(settings);
            if (crm.configured && crm.shouldAutoSend(waType as any) && (ord.customer_whatsapp || ord.customer_phone)) {
              const text = buildServerOrderWhatsAppMessage(waType, ord, settings, undefined, { baseUrl: resolveRequestOrigin(req) });
              const dispatch = deps?.dispatchWhatsApp || dispatchWhatsAppViaCrm;
              await dispatch(sql, {
                recipient: ord.customer_whatsapp || ord.customer_phone,
                text,
                type: waType,
                orderId: ord.id,
                orderNumber: ord.order_number,
                settings
              });
            }
          }
        }
      } catch {}
    }
    return true;
  }

  if (method === 'getSecurityShieldReport') {
    return getRateLimitSecurityReport(sql);
  }

  if (method === 'getMetaFeedConfig') {
    const current = (await store.getStoreSettings().catch(() => null)) || {};
    let token = String(current.meta_feed_token || process.env.META_FEED_SECRET || '').trim();
    if (!token && typeof store.updateStoreSettings === 'function') {
      token = randomBytes(24).toString('hex');
      await store.updateStoreSettings({ ...current, meta_feed_token: token }).catch(() => {});
    }
    return { token, hasToken: Boolean(token) };
  }

  if (method === 'rotateMetaFeedToken') {
    const current = (await store.getStoreSettings().catch(() => null)) || {};
    const token = randomBytes(24).toString('hex');
    if (typeof store.updateStoreSettings === 'function') {
      await store.updateStoreSettings({ ...current, meta_feed_token: token });
    }
    if (!deps) {
      await logAudit({ actorId: user?.id, actorName: user?.name, action: 'META_FEED_TOKEN_ROTATED', entity: 'settings', entityId: 'main' });
    }
    return { success: true, token };
  }

  if (method === 'getOrderDetails') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'order_details_ip',
        maxHits: 30,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/store:getOrderDetails',
        message: 'تم تجاوز محاولات عرض تفاصيل الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const number = String(args[0] || '').trim().replace(/^#/, '').toUpperCase();
    const isAdminViewer = Boolean(user && hasAny(user, orderSections));
    if (!/^QMR-[A-Z0-9-]{4,80}$/.test(number)) {
      throw fail(403, 'غير مصرح لك بعرض تفاصيل هذا الطلب — العرض متاح لصاحب الطلب أو الإدارة فقط.');
    }
    const rows = await sql`SELECT * FROM orders WHERE upper(order_number)=${number} LIMIT 1`;
    const row = rows?.[0];
    const hasGuestCapability = Boolean(row && hasMatchingGuestOrderToken(req, row.guest_access_hash));
    if (!user && !hasGuestCapability) {
      throw Object.assign(fail(401, 'يجب تسجيل الدخول بحسابك أو بحساب الإدارة لعرض تفاصيل هذا الطلب.'), { code: 'AUTH_REQUIRED' });
    }
    const isDirectAccountOwner = Boolean(user?.id && row?.customer_id && String(row.customer_id) === String(user.id));
    const isVerifiedEmailOwner = Boolean(
      user &&
      row?.customer_email &&
      user.email &&
      user.email_verified !== false &&
      String(row.customer_email).trim().toLowerCase() === String(user.email).trim().toLowerCase()
    );
    const isOwnerViewer = isDirectAccountOwner || isVerifiedEmailOwner;
    if (!row || (!isAdminViewer && !isOwnerViewer && !hasGuestCapability)) {
      throw fail(403, 'غير مصرح لك بعرض تفاصيل هذا الطلب — العرض متاح لصاحب الطلب أو الإدارة فقط.');
    }
    let transaction = null;
    if (isAdminViewer) {
      const txRows = await sql`
        SELECT provider, status, gateway_reference, response_code, failure_reason, created_at
        FROM payment_transactions
        WHERE upper(order_number) = ${number}
        ORDER BY created_at DESC LIMIT 1
      `.catch(() => []);
      transaction = txRows?.[0] || null;
    }
    return {
      order: mapRowToOrder(row),
      canAdminManage: isAdminViewer,
      transaction
    };
  }

  if (method === 'trackOrder') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'track_order_ip',
        maxHits: 15,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/store:trackOrder',
        message: 'تم تجاوز محاولات تتبع الطلبات مؤقتاً. انتظر قليلاً ثم أعد المحاولة.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const number = String(args[0] || '').trim().replace(/^#/, '').toUpperCase();
    const phone = normalizePhone(String(args[1] || ''));
    if (!/^QMR-[A-Z0-9-]{4,80}$/.test(number) || phone.length !== 11) throw fail(400, 'اكتب رقم الطلب ورقم الهاتف المسجل معًا.');
    const rows = await sql`SELECT * FROM orders WHERE upper(order_number)=${number} AND customer_phone=${phone} LIMIT 1`;
    return rows[0] ? mapRowToOrder(rows[0]) : null;
  }

  if (method === 'retryOrderPayment') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'retry_payment_ip',
        maxHits: 20,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/store:retryOrderPayment',
        message: 'تم تجاوز محاولات إعادة الدفع مؤقتاً. انتظر قليلاً ثم أعد المحاولة.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const orderSettings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
    const retryRes = await retryGatewayPaymentForOrder(sql, {
      orderNumber: String(payload.orderNumber || ''),
      token: String(payload.token || ''),
      phone: String(payload.phone || ''),
      userEmail: user?.email,
      baseUrl: resolveRequestOrigin(req),
      settings: orderSettings,
      fetchFn: deps?.fetch
    });
    if (!retryRes.ok) {
      throw Object.assign(fail(retryRes.status || 400, retryRes.error || 'تعذر إعادة محاولة الدفع.'), {
        alreadyPaid: Boolean(retryRes.alreadyPaid)
      });
    }
    return {
      success: true,
      order_number: retryRes.orderNumber,
      checkoutUrl: retryRes.checkoutUrl
    };
  }

  if (method === 'createOrder') {
    if (!deps?.skipBotId) {
      const botCheck = await verifyBotIdIfActive(req, 'basic', deps);
      if (botCheck.blocked) throw Object.assign(fail(403, 'تم حظر محاولة الطلب الآلي بواسطة نظام الحماية.'), { code: 'BOT_BLOCKED' });
    }
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'create_order_ip',
        maxHits: 12,
        windowSeconds: 600,
        blockSeconds: 600,
        path: '/api/store:createOrder',
        message: 'تم إرسال عدد كبير من الطلبات خلال دقائق. يرجى الانتظار قليلاً أو التواصل عبر واتساب.'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const order = args[0];
    if (!order || !Array.isArray(order.items) || !order.items.length || order.items.length > 100) throw fail(400, 'الطلب غير صالح.');
    if (!Number.isFinite(order.shipping_fee) || order.shipping_fee < 0 || !Number.isFinite(order.subtotal) || !Number.isFinite(order.total)) {
      throw fail(400, 'إجمالي الطلب غير صالح.');
    }
    const rawIdemKey = String(order.idempotency_key || req?.headers?.['x-idempotency-key'] || '').trim();
    const idempotencyKey = /^[a-zA-Z0-9_-]{8,120}$/.test(rawIdemKey) ? rawIdemKey : null;
    if (order.items.some((i: any) => {
      const price = Number(i.unitPrice ?? i.product?.price);
      return !i.product?.id || !Number.isInteger(i.quantity) || i.quantity <= 0 || i.quantity > 1000 || !Number.isFinite(price) || price <= 0;
    })) {
      throw fail(400, 'كميات أو أسعار الطلب غير صالحة.');
    }
    const phone = normalizePhone(String(order.customer_phone || ''));
    const safeName = sanitizeText(String(order.customer_name || ''), 160);
    const safeAddressDetails = sanitizeText(String(order.address_details || ''), 400);
    const safeCity = sanitizeText(String(order.city || ''), 120);
    const safeGov = sanitizeText(String(order.governorate || ''), 120);
    const safeNotes = sanitizeText(String(order.notes || ''), 500);
    const safeMapsUrl = order.google_maps_url ? sanitizeGoogleMapsUrl(order.google_maps_url) : '';
    if (order.google_maps_url && !safeMapsUrl) {
      throw fail(400, 'رابط الخريطة المرفق غير صالح.');
    }
    if (phone.length !== 11 || !safeName || !safeGov || !safeAddressDetails || !['cod', 'instapay', 'vodafone_cash', 'card', 'credit_card'].includes(order.payment_method)) {
      throw fail(400, 'راجع اسم العميل والهاتف ومنطقة التوصيل والعنوان وطريقة الدفع.');
    }
    const orderSettings = (typeof store?.getStoreSettings === 'function' ? await store.getStoreSettings().catch(() => ({})) : {}) || {};
    const useGateway = shouldRouteOrderToGateway(order.payment_method, orderSettings);
    if (normalizeGatewayMethod(order.payment_method) === 'card' && !useGateway && !deps?.allowUnconfiguredCard) {
      throw fail(400, 'الدفع بالبطاقة الإلكترونية غير مفعّل بعد من إعدادات بوابة الدفع.');
    }

    // Idempotency guard: never create duplicate orders or double-charge when users retry on flaky mobile connections
    if (idempotencyKey) {
      const existingOrderRows = await sql`SELECT * FROM orders WHERE idempotency_key = ${idempotencyKey} LIMIT 1`.catch(() => []);
      if (existingOrderRows?.[0]) {
        const existingOrd = mapRowToOrder(existingOrderRows[0]);
        if (useGateway && !deps?.skipGatewayCheckout) {
          const gatewaySession = await createGatewayCheckoutSession(sql, {
            order: existingOrd,
            baseUrl: resolveRequestOrigin(req),
            settings: orderSettings,
            fetchFn: deps?.fetch
          });
          return {
            success: true,
            duplicate: true,
            id: existingOrd.id,
            order_number: existingOrd.order_number,
            payment: gatewaySession
          };
        }
        return { success: true, duplicate: true, id: existingOrd.id, order_number: existingOrd.order_number };
      }
    }

    // Authoritative server-side item pricing from PostgreSQL products catalog
    const productIds = Array.from(new Set(order.items.map((i: any) => String(i.product?.id || '').trim()).filter(Boolean)));
    const dbProductRows = productIds.length > 0
      ? await sql`SELECT id, name_ar, price, variants, stock_quantity, is_active FROM products WHERE id = ANY(${productIds})`.catch(() => [])
      : [];
    let resolvedItems = order.items;
    if (Array.isArray(dbProductRows) && dbProductRows.length > 0) {
      const byId = new Map(dbProductRows.map((p: any) => [String(p.id), p]));
      resolvedItems = order.items.map((item: any) => {
        const dbProd = byId.get(String(item.product.id));
        if (!dbProd || dbProd.is_active === false) {
          throw fail(400, 'أحد المنتجات في سلتك لم يعد متاحاً حالياً.');
        }
        if (Number(dbProd.stock_quantity || 0) < Number(item.quantity || 0)) {
          throw fail(400, `الكمية المتاحة من "${dbProd.name_ar}" غير كافية لإتمام الطلب.`);
        }
        let serverUnitPrice = Number(dbProd.price || 0);
        const variants = Array.isArray(dbProd.variants) ? dbProd.variants : [];
        if (variants.length > 0) {
          const matchedVariant =
            (item.variantId && variants.find((v: any) => String(v.id || '') === String(item.variantId))) ||
            (item.selectedSize && variants.find((v: any) => String(v.label || '') === String(item.selectedSize))) ||
            (variants.length === 1 ? variants[0] : null);
          if (!matchedVariant) {
            throw fail(400, `يرجى تحديد حجم العبوة لمنتج "${dbProd.name_ar}" بشكل صحيح.`);
          }
          serverUnitPrice = Number(matchedVariant.price || 0);
        }
        const submittedPrice = Number(item.unitPrice ?? item.product?.price);
        if (!Number.isFinite(serverUnitPrice) || serverUnitPrice <= 0 || Math.abs(submittedPrice - serverUnitPrice) > 0.011) {
          throw fail(400, 'أسعار المنتجات المرسلة لا تطابق أسعار المتجر الحالية. حدّث السلة وأعد المحاولة.');
        }
        return {
          ...item,
          unitPrice: serverUnitPrice,
          product: { ...item.product, name_ar: dbProd.name_ar || item.product?.name_ar, price: Number(dbProd.price || serverUnitPrice) }
        };
      });
    }

    const serverSubtotal = Math.round(
      resolvedItems.reduce((sum: number, i: any) => sum + Number(i.unitPrice ?? i.product.price) * i.quantity, 0) * 100
    ) / 100;
    if (Math.abs(serverSubtotal - order.subtotal) > 0.011) throw fail(400, 'راجع إجمالي المنتجات في السلة.');

    const offerEvaluation = evaluateBundleOffers(resolvedItems, orderSettings?.bundle_offers);
    const serverDiscount = offerEvaluation.totalDiscount;
    const appliedOffers = offerEvaluation.appliedOffers;
    const submittedDiscount = Number(order.discount || 0);
    if (
      (serverDiscount > 0 || (Number.isFinite(submittedDiscount) && submittedDiscount > 0)) &&
      (!Number.isFinite(submittedDiscount) || Math.abs(submittedDiscount - serverDiscount) > 0.011)
    ) {
      throw fail(400, 'تم تحديث العروض المفعّلة أو قيمة الخصم غير مطابقة. حدّث السلة وأعد المحاولة.');
    }
    const netSubtotal = Math.max(0, Math.round((serverSubtotal - serverDiscount) * 100) / 100);

    const shippingCalc = resolveShippingDetails(
      safeGov,
      netSubtotal,
      orderSettings,
      String(order.selected_zone_id || safeCity || '')
    );
    const enforceServerShipping = !deps || Boolean(deps.strictServerPricing);
    if (enforceServerShipping && Math.abs(Number(order.shipping_fee) - shippingCalc.shippingFee) > 0.011) {
      throw fail(400, 'رسوم الشحن لا تطابق تعريفة المحافظة الحالية. أعد تحميل الصفحة وأعد المحاولة.');
    }
    const serverShippingFee = enforceServerShipping ? shippingCalc.shippingFee : Number(order.shipping_fee);
    const vatRate = Math.max(0, Math.min(30, Number(orderSettings?.vat_rate || 0) || 0));
    const vatAmount = vatRate > 0 ? Math.round(netSubtotal * (vatRate / 100) * 100) / 100 : 0;
    const serverTotal = Math.round((netSubtotal + serverShippingFee + vatAmount) * 100) / 100;
    if (Math.abs(Number(order.total) - serverTotal) > 0.011 && (vatAmount === 0 || serverDiscount > 0)) {
      throw fail(400, 'إجمالي الطلب غير صالح أو تم تحديث العروض. أعد تحميل السلة وأعد المحاولة.');
    }

    const safeOrderNumber = /^QMR-[A-Z0-9-]{4,80}$/.test(String(order.order_number || '').trim())
      ? String(order.order_number).trim()
      : `QMR-${Date.now().toString(36).toUpperCase()}-${randomBytes(2).toString('hex').toUpperCase()}`;
    const safeOrderId = typeof order.id === 'string' && /^[a-zA-Z0-9_-]{4,80}$/.test(order.id)
      ? order.id
      : `ord-${randomBytes(8).toString('hex')}`;
    const invoiceNumber = `INV-${safeOrderNumber.replace(/^QMR-/, '')}`;
    const guestAccessToken = randomBytes(32).toString('hex');
    const guestAccessHash = createHash('sha256').update(guestAccessToken).digest('hex');

    const saved = await saveOrder(sql, {
      ...order,
      id: safeOrderId,
      order_number: safeOrderNumber,
      customer_id: user?.id || undefined,
      customer_name: safeName,
      customer_phone: phone,
      customer_email: user?.email || order.customer_email || null,
      governorate: safeGov,
      city: safeCity,
      address_details: safeAddressDetails,
      notes: safeNotes,
      google_maps_url: safeMapsUrl || undefined,
      items: resolvedItems,
      subtotal: serverSubtotal,
      discount: serverDiscount,
      applied_offers: appliedOffers,
      shipping_fee: serverShippingFee,
      vat_rate: vatRate,
      vat_amount: vatAmount,
      total: serverTotal,
      invoice_number: invoiceNumber,
      idempotency_key: idempotencyKey || undefined,
      guest_access_hash: guestAccessHash,
      payment_status: 'unpaid',
      order_status: 'pending'
    });
    if (saved) {
      const existingTokens = getGuestOrderTokensFromCookie(req);
      const nextTokens = [...existingTokens, guestAccessToken].slice(-10);
      const secure = process.env.NODE_ENV === 'production' || req.headers?.['x-forwarded-proto'] === 'https';
      appendSetCookie(
        res,
        `qamar_guest_orders=${encodeURIComponent(nextTokens.join(','))}; HttpOnly; SameSite=Lax; Path=/; Max-Age=2592000${secure ? '; Secure' : ''}`
      );
    }
    if (saved && order.session_id) {
      store
        .trackActivity({
          sessionId: String(order.session_id),
          customerId: user?.id,
          customerName: safeName,
          customerPhone: phone,
          customerEmail: user?.email || order.customer_email,
          actionType: 'order_placed',
          targetId: safeOrderNumber,
          metadata: { total: serverTotal, discount: serverDiscount, payment_method: order.payment_method }
        })
        .catch(() => {});
    }
    const fullOrder = {
      ...order,
      id: safeOrderId,
      order_number: safeOrderNumber,
      customer_name: safeName,
      customer_phone: phone,
      customer_email: user?.email || order.customer_email || undefined,
      governorate: safeGov,
      city: safeCity,
      address_details: safeAddressDetails,
      subtotal: serverSubtotal,
      discount: serverDiscount,
      applied_offers: appliedOffers,
      shipping_fee: serverShippingFee,
      vat_rate: vatRate,
      vat_amount: vatAmount,
      total: serverTotal,
      invoice_number: invoiceNumber,
      payment_status: 'unpaid',
      order_status: 'pending'
    };
    if (saved) {
      try {
        const crm = resolveCrmConfig(orderSettings);
        const emailCfg = resolveEmailConfig(orderSettings);
        const dispatch = deps?.dispatchWhatsApp || dispatchWhatsAppViaCrm;
        const customerRecipient = order.customer_whatsapp || phone;
        const wantAdminNewOrder = crm.shouldAutoSend('admin_new_order');
        const adminRecipients = wantAdminNewOrder ? crm.adminAlertRecipients : [];
        const canRunWa = !deps || Boolean(deps.dispatchWhatsApp);
        const canRunEmail =
          emailCfg.mirrorAdminWhatsApp &&
          emailCfg.adminRecipients.length > 0 &&
          (Boolean(deps?.dispatchEmail) ||
            (emailCfg.configured && (!deps?.dispatchWhatsApp || Boolean(deps?.fetch) || Boolean(orderSettings?.resend_api_key || orderSettings?.smtp_pass))));

        const reqOrigin = resolveRequestOrigin(req);
        const useAsyncQueue = !deps;
        const jobs: Promise<any>[] = [];
        if (canRunWa && crm.configured && crm.shouldAutoSend('order_confirmed') && customerRecipient) {
          const payload = {
            recipient: customerRecipient,
            text: buildServerOrderWhatsAppMessage('order_confirmed', fullOrder, orderSettings, undefined, { baseUrl: reqOrigin }),
            type: 'order_confirmed',
            orderId: safeOrderId,
            orderNumber: safeOrderNumber,
            settings: orderSettings
          };
          jobs.push(useAsyncQueue ? enqueueBackgroundJob(sql, 'whatsapp', payload) : dispatch(sql, payload));
        }
        if (wantAdminNewOrder) {
          const adminText = buildServerOrderWhatsAppMessage('admin_new_order', fullOrder, orderSettings, undefined, { baseUrl: reqOrigin });
          if (canRunWa && crm.configured && adminRecipients.length > 0) {
            for (const adminPhone of adminRecipients) {
              const payload = {
                recipient: adminPhone,
                text: adminText,
                type: 'admin_new_order',
                orderId: safeOrderId,
                orderNumber: safeOrderNumber,
                settings: orderSettings
              };
              jobs.push(useAsyncQueue ? enqueueBackgroundJob(sql, 'whatsapp', payload) : dispatch(sql, payload));
            }
          }
          if (canRunEmail) {
            const payload = {
              type: 'admin_new_order',
              text: adminText,
              order: fullOrder,
              settings: orderSettings,
              baseUrl: reqOrigin,
              dispatchEmail: deps?.dispatchEmail,
              fetchFn: deps?.fetch
            };
            jobs.push(useAsyncQueue ? enqueueBackgroundJob(sql, 'admin_email', payload) : dispatchAdminNotificationEmail(sql, payload));
          }
        }
        if (useAsyncQueue && emailCfg.configured && fullOrder.customer_email) {
          const orderUrl = `${reqOrigin.replace(/\/$/, '')}/ar/orders/${encodeURIComponent(safeOrderNumber)}`;
          jobs.push(
            enqueueBackgroundJob(sql, 'customer_email', {
              to: fullOrder.customer_email,
              subject: `تأكيد طلبك ${safeOrderNumber} وفاتورتك الإلكترونية — قمر للعطور`,
              text: `شكراً لطلبك من قمر للعطور!\nرقم الطلب: ${safeOrderNumber}\nرقم الفاتورة: ${invoiceNumber}\n${serverDiscount > 0 ? `خصم العروض: -${serverDiscount} ج.م\n` : ''}الإجمالي: ${serverTotal} ج.م\nمتابعة الطلب والفاتورة: ${orderUrl}`,
              html: `<div dir="rtl" style="font-family:Cairo,Tahoma,sans-serif;max-width:560px;margin:auto;padding:24px;background:#fff;border:1px solid #eee;border-radius:16px;"><h2>تم استلام طلبك بنجاح 🎉</h2><p>رقم الطلب: <strong>${safeOrderNumber}</strong></p><p>رقم الفاتورة الإلكترونية: <strong>${invoiceNumber}</strong></p>${serverDiscount > 0 ? `<p style="color:#047857;">خصم العروض: <strong>-${serverDiscount} ج.م</strong></p>` : ''}<p>الإجمالي: <strong>${serverTotal} ج.م</strong></p><p><a href="${orderUrl}" style="display:inline-block;background:#fe9931;color:#fff;padding:10px 22px;border-radius:999px;text-decoration:none;font-weight:bold;">عرض الطلب والفاتورة QR</a></p></div>`,
              settings: orderSettings
            })
          );
        }
        if (jobs.length > 0) await Promise.allSettled(jobs);
      } catch {}
    }
    if (saved && useGateway && !deps?.skipGatewayCheckout) {
      const gatewaySession = await createGatewayCheckoutSession(sql, {
        order: fullOrder,
        baseUrl: resolveRequestOrigin(req),
        settings: orderSettings,
        fetchFn: deps?.fetch
      });
      return {
        success: true,
        id: safeOrderId,
        order_number: safeOrderNumber,
        payment: gatewaySession
      };
    }
    return saved;
  }

  if (method === 'submitProductReview') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'review_submit_ip',
        maxHits: 10,
        windowSeconds: 900,
        blockSeconds: 900,
        path: '/api/store:submitProductReview'
      });
      if (rl.limited) throw Object.assign(fail(429, rl.error), { code: 'RATE_LIMITED' });
    }
    const data = args[0] || {};
    return store.submitProductReview({ ...data, user_id: user?.id || data.user_id });
  }

  if (method === 'getProductReviews') {
    const [productId, sessionId] = args;
    if (!productId || typeof productId !== 'string') return [];
    return store.getProductReviews(productId, sessionId, user?.id);
  }

  if (method === 'reportClientIncident') {
    if (!deps?.skipRateLimit) {
      const rl = await enforceRateLimitOr429(req, res, sql, {
        bucket: 'client_incident_ip',
        maxHits: 15,
        windowSeconds: 300,
        blockSeconds: 600,
        path: '/api/store:reportClientIncident'
      });
      if (rl.limited) return { ok: false, limited: true };
    }
    const raw = args[0] && typeof args[0] === 'object' ? args[0] : {};
    const allowedKinds = new Set(['error_boundary', 'js_error', 'unhandled_rejection', 'slow_page', 'slow_lcp']);
    const kind = allowedKinds.has(String(raw.kind || '')) ? String(raw.kind) : 'js_error';
    const rawPath = String(raw.path || '/').split('?')[0].split('#')[0];
    const cleanPath = sanitizeText(rawPath, 160).replace(/[^\w\-\/]/g, '') || '/';
    const cleanMessage = sanitizeText(String(raw.message || kind), 400);
    const durationMs = Number.isFinite(Number(raw.durationMs)) ? Math.min(60_000, Math.max(0, Math.round(Number(raw.durationMs)))) : null;
    const severity = kind === 'error_boundary' ? 'error' : kind === 'slow_page' || kind === 'slow_lcp' ? 'warn' : 'error';
    const shouldNotify = kind === 'error_boundary';
    await recordSystemError(sql, {
      severity,
      source: `client:${kind}`,
      message: cleanMessage || `Client incident (${kind}) on ${cleanPath}`,
      context: {
        kind,
        path: cleanPath,
        durationMs,
        deviceType: sanitizeText(String(raw.deviceType || ''), 24),
        pageWasHidden: Boolean(raw.pageWasHidden)
      },
      alertAdmin: shouldNotify,
      dispatchWorkflow: false,
      dedupeKey: `client:${kind}:${cleanPath}`,
      dedupeWindowSeconds: 3600
    }).catch(() => {});
    return { ok: true };
  }

  if (['trackActivity', 'syncActiveCart', 'getPersonalizedRecommendations'].includes(method)) {
    if (typeof (store as any)[method] !== 'function') throw fail(400, 'الإجراء غير مدعوم.');
    const payload = args[0] && typeof args[0] === 'object' ? args[0] : {};
    if (method === 'trackActivity' && user?.id) {
      payload.customerId = user.id;
    }
    return (store as any)[method](payload);
  }

  if (policies[method]) {
    if (typeof (store as any)[method] !== 'function') throw fail(400, 'الإجراء غير مدعوم.');
    const actor = user ? { id: user.id, name: user.name } : undefined;
    if (method === 'updateProduct') args[2] = actor;
    if (method === 'deleteProduct') args[1] = actor;
    if (method === 'createCollection') args[1] = actor;
    if (method === 'updateCollection') args[2] = actor;
    if (method === 'deleteCollection') args[1] = actor;
    if (method === 'updateProductReviewStatus') args[2] = actor;
    if (method === 'deleteProductReview') args[1] = actor;
    if (method === 'upsertOilReserve') args[1] = actor;
    if (method === 'upsertFragranceNotes') args[1] = actor;
    if (method === 'resolveSystemError') args[1] = actor;
    if (method === 'updateBreachReportStatus') args[3] = actor;
    if (['updateOrderStatus', 'confirmPacking'].includes(method)) {
      const options = { ...(args[2] || {}), actor };
      if (options.override && !isFullAdmin(user)) throw forbidden();
      args[2] = options;
    }
    if (method === 'recordDeliveryRefusal') args[3] = actor;
    if (method === 'addSupplierQuote') args[3] = actor;
    if (method === 'escalateSupportTicket') args[2] = actor;
    if (method === 'closeSupportTicket') args[1] = actor;
    return (store as any)[method](...args);
  }

  throw fail(400, 'الإجراء غير مدعوم.');
}

async function handleWatchdogStatus(req: any, res: any, reqSql: any) {
  const cronSecret = String(process.env.CRON_SECRET || '').trim();
  const auth = String(req?.headers?.authorization || '').trim();
  const supplied = auth.startsWith('Bearer ') ? auth.slice(7).trim() : '';
  if (!cronSecret || !safeTokenMatches(cronSecret, supplied)) {
    return res.status(401).json({ ok: false, error: 'Unauthorized watchdog request' });
  }

  const startedAt = Date.now();
  try {
    await ensureSystemErrorsTable(reqSql);
    await ensureBreachReportsTable(reqSql);
    await ensureBackgroundJobsTable(reqSql);
    await reqSql`SELECT 1;`;
    const dbLatencyMs = Date.now() - startedAt;

    const [openAlertsRows, jobCountsRows, breachRows, prodRows, orders24Rows, rateReport] = await Promise.all([
      reqSql`
        SELECT id, severity, source, left(message, 220) AS message, created_at
        FROM system_errors
        WHERE resolved = false
        ORDER BY created_at DESC
        LIMIT 20;
      `.catch(() => []),
      reqSql`
        SELECT
          COUNT(*) FILTER (WHERE status = 'pending' AND attempts = 0)::int AS pending,
          COUNT(*) FILTER (WHERE status = 'pending' AND attempts > 0)::int AS retry,
          COUNT(*) FILTER (WHERE status = 'processing')::int AS processing,
          COUNT(*) FILTER (WHERE status = 'failed')::int AS failed,
          COUNT(*) FILTER (WHERE status = 'skipped')::int AS skipped,
          COUNT(*) FILTER (WHERE status = 'completed')::int AS completed
        FROM background_jobs;
      `.catch(() => [{ pending: 0, retry: 0, processing: 0, failed: 0, skipped: 0, completed: 0 }]),
      reqSql`
        SELECT COUNT(*)::int AS cnt
        FROM breach_reports
        WHERE status IN ('open', 'investigating');
      `.catch(() => [{ cnt: 0 }]),
      reqSql`SELECT COUNT(*)::int AS cnt FROM products;`.catch(() => [{ cnt: 0 }]),
      reqSql`SELECT COUNT(*)::int AS cnt FROM orders WHERE created_at > NOW() - INTERVAL '24 hours';`.catch(() => [{ cnt: 0 }]),
      getRateLimitSecurityReport(reqSql).catch(() => ({ activeBlocks: [], recentHighTraffic: [] }))
    ]);

    return res.status(200).json({
      ok: true,
      timestamp: new Date().toISOString(),
      dbLatencyMs,
      productsCount: Number(prodRows?.[0]?.cnt || 0),
      ordersLast24h: Number(orders24Rows?.[0]?.cnt || 0),
      openAlerts: openAlertsRows || [],
      security: {
        activeRateLimitAlerts: Array.isArray(rateReport?.activeBlocks) ? rateReport.activeBlocks.length : 0,
        openBreachReportsCount: Number(breachRows?.[0]?.cnt || 0)
      },
      backgroundJobs: jobCountsRows?.[0] || { pending: 0, retry: 0, processing: 0, failed: 0, skipped: 0, completed: 0 },
      neonConfigured: Boolean(process.env.NEON_API_KEY && process.env.NEON_PROJECT_ID)
    });
  } catch (err: any) {
    return res.status(503).json({
      ok: false,
      timestamp: new Date().toISOString(),
      dbLatencyMs: Date.now() - startedAt,
      error: 'Watchdog probe failed'
    });
  }
}

export default async function handler(req: any, res: any, deps?: any) {
  res.setHeader('Cache-Control', 'no-store');
  const reqSql = deps?.sql || database();

  // Protected cron/watchdog endpoints bypass CORS/sameOrigin checks and verify CRON_SECRET timing-safely
  if (req.method === 'GET' || req.method === 'POST') {
    const reqUrl = new URL(String(req?.url || '/api/store'), 'http://localhost');
    const cronMode = reqUrl.searchParams.get('cron');
    if (cronMode === 'watchdog-status') {
      return handleWatchdogStatus(req, res, reqSql);
    }
    if (cronMode === 'jobs') {
      return cronJobsHandler(req, res, deps);
    }
  }

  if (!handleStrictCors(req, res)) {
    return res.status(403).json({ error: 'مصدر الطلب غير مسموح به.' });
  }
  if (req.method === 'OPTIONS') {
    return res.status(204).end();
  }
  if (!sameOrigin(req)) {
    await recordSystemError(reqSql, {
      severity: 'warn',
      source: 'security.csrfBlocked',
      message: 'Blocked cross-origin request to /api/store',
      context: { method: req.method, ipMasked: maskClientIp(extractClientIp(req)) },
      alertAdmin: false,
      dispatchWorkflow: false,
      dedupeKey: `csrf:${maskClientIp(extractClientIp(req))}`,
      dedupeWindowSeconds: 3600
    }).catch(() => {});
    return res.status(403).json({ error: 'الطلب يجب أن يأتي من المتجر نفسه.' });
  }

  if (req.method === 'GET') {
    if (!deps?.skipRateLimit) {
      const rlGet = await enforceRateLimitOr429(req, res, reqSql, {
        bucket: 'api_get_ip',
        maxHits: 75,
        windowSeconds: 60,
        blockSeconds: 120,
        path: '/api/store[GET]'
      });
      if (rlGet.limited) return res.status(429).json({ error: rlGet.error, code: 'RATE_LIMITED' });
    }
    const parsed = parsePublicGetRequest(req.url);
    if (!parsed) return res.status(405).json({ error: 'Method Not Allowed' });
    try {
      const result = await withSpan('api.store.get', { 'rpc.method': parsed.method }, () =>
        execute(req, res, parsed, { ...(deps || {}), user: null })
      );
      const cacheable =
        parsed.method === 'getProducts'
          ? Boolean(result && typeof result.total === 'number' && result.total > 0)
          : parsed.method === 'getCollections' || parsed.method === 'getFragranceNotes'
            ? Array.isArray(result) && result.length > 0
            : Boolean(result && typeof result === 'object');
      if (cacheable) res.setHeader('Cache-Control', PUBLIC_CACHE_HEADER);
      return res.status(200).json({ result: result ?? null });
    } catch (error: any) {
      res.setHeader('Cache-Control', 'no-store');
      console.error('[store]', error.status || 500, error.message?.slice(0, 100));
      if (!error?.status || error.status >= 500) {
        await recordSystemError(reqSql, {
          severity: 'error',
          source: 'api/store[GET]',
          message: String(error?.message || 'Unexpected GET failure'),
          context: { method: parsed.method }
        }).catch(() => {});
      }
      return res.status(error.status || 500).json({ error: safePublicErrorMessage(error, 'تعذر تنفيذ الطلب.') });
    }
  }

  if (req.method !== 'POST') return res.status(405).json({ error: 'Method Not Allowed' });
  if (!deps?.skipRateLimit) {
    const rlPost = await enforceRateLimitOr429(req, res, reqSql, {
      bucket: 'api_post_ip',
      maxHits: 80,
      windowSeconds: 60,
      blockSeconds: 120,
      path: '/api/store[POST]'
    });
    if (rlPost.limited) return res.status(429).json({ error: rlPost.error, code: 'RATE_LIMITED' });
  }
  let parsedMethod = 'unknown';
  try {
    const body = typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
    parsedMethod = String(body?.method || 'unknown').slice(0, 64);
    if (JSON.stringify(body).length > 3_000_000) return res.status(413).json({ error: 'حجم الطلب أكبر من المسموح.' });
    const result = await withSpan('api.store.post', { 'rpc.method': parsedMethod }, () =>
      execute(req, res, body, deps)
    );
    return res.status(200).json({ result: result ?? null });
  } catch (error: any) {
    console.error('[store]', error.status || 500, error.code || error.message?.slice(0, 100));
    if (!error?.status || error.status >= 500) {
      await recordSystemError(reqSql, {
        severity: 'error',
        source: 'api/store[POST]',
        message: String(error?.message || 'Unexpected POST failure'),
        context: { method: parsedMethod }
      }).catch(() => {});
    }
    return res.status(error.status || 500).json({
      error: safePublicErrorMessage(error, 'تعذر تنفيذ الطلب في الخادم. حاول مرة أخرى.'),
      code: error.status ? error.code : undefined
    });
  }
}
