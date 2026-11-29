import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { logAudit, mapRowToOrder } from './store.js';
import { buildServerOrderWhatsAppMessage, dispatchWhatsAppViaCrm, resolveCrmConfig, type GatewayTransactionMeta } from './whatsappCrm.js';
import { dispatchAdminNotificationEmail, resolveEmailConfig } from './mailer.js';
import { normalizePhone } from '../src/utils/deliveryAddress.js';
import { decryptSecret, resolveRuntimeSecret } from '../lib/security.js';
import { recordSystemError } from '../lib/monitoring.js';

export type PaymentGatewayProvider = 'none' | 'kashier' | 'paymob';
export type PaymentGatewayMode = 'test' | 'live';

export interface ResolvedGatewayConfig {
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  merchantId: string;
  apiKey: string;
  secretKey: string;
  publicKey: string;
  hmacSecret: string;
  cardIntegrationId: string;
  walletIntegrationId: string;
  instapayIntegrationId: string;
  enableCard: boolean;
  enableWallet: boolean;
  enableInstapay: boolean;
  hasApiKey: boolean;
  hasSecretKey: boolean;
  hasHmacSecret: boolean;
  envConfigured: boolean;
  configured: boolean;
  methods: {
    card: boolean;
    wallet: boolean;
    instapay: boolean;
  };
}

export function normalizeGatewayMethod(rawMethod: string): 'cod' | 'card' | 'wallet' | 'instapay' {
  const m = String(rawMethod || '').trim().toLowerCase();
  if (m === 'card' || m === 'credit_card') return 'card';
  if (m === 'vodafone_cash' || m === 'wallet') return 'wallet';
  if (m === 'instapay') return 'instapay';
  return 'cod';
}

export function resolvePaymentGatewayConfig(settings?: any): ResolvedGatewayConfig {
  const s = settings && typeof settings === 'object' ? settings : {};
  const envProvider = String(process.env.PAYMENT_GATEWAY_PROVIDER || '').trim().toLowerCase();
  const dbProvider = String(s.payment_gateway_provider || '').trim().toLowerCase();
  const rawProvider = dbProvider || envProvider || 'none';
  const provider: PaymentGatewayProvider =
    rawProvider === 'kashier' || rawProvider === 'paymob' ? rawProvider : 'none';

  const rawMode = String(s.payment_gateway_mode || process.env.PAYMENT_GATEWAY_MODE || 'test').trim().toLowerCase();
  const mode: PaymentGatewayMode = rawMode === 'live' ? 'live' : 'test';

  const merchantId = String(s.payment_gateway_merchant_id || process.env.KASHIER_MERCHANT_ID || '').trim();
  const apiKey = decryptSecret(String(
    s.payment_gateway_api_key ||
      (provider === 'kashier' ? process.env.KASHIER_API_KEY : process.env.PAYMOB_API_KEY) ||
      ''
  ).trim()).trim();
  const secretKey = decryptSecret(String(
    s.payment_gateway_secret_key ||
      (provider === 'kashier' ? process.env.KASHIER_SECRET_KEY : process.env.PAYMOB_SECRET_KEY) ||
      ''
  ).trim()).trim();
  const publicKey = String(s.payment_gateway_public_key || process.env.PAYMOB_PUBLIC_KEY || '').trim();
  const hmacSecret = decryptSecret(String(s.payment_gateway_hmac_secret || process.env.PAYMOB_HMAC_SECRET || '').trim()).trim();

  const cardIntegrationId = String(s.payment_gateway_card_integration_id || process.env.PAYMOB_CARD_INTEGRATION_ID || '').trim();
  const walletIntegrationId = String(s.payment_gateway_wallet_integration_id || process.env.PAYMOB_WALLET_INTEGRATION_ID || '').trim();
  const instapayIntegrationId = String(s.payment_gateway_instapay_integration_id || process.env.PAYMOB_INSTAPAY_INTEGRATION_ID || '').trim();

  const enableCard = s.payment_gateway_enable_card !== false;
  const enableWallet = Boolean(s.payment_gateway_enable_wallet);
  const enableInstapay = Boolean(s.payment_gateway_enable_instapay);

  const envConfigured = Boolean(
    (provider === 'kashier' && process.env.KASHIER_MERCHANT_ID && process.env.KASHIER_API_KEY) ||
      (provider === 'paymob' && process.env.PAYMOB_SECRET_KEY && process.env.PAYMOB_PUBLIC_KEY)
  );

  const kashierReady = provider === 'kashier' && Boolean(merchantId && apiKey);
  const paymobHasAnyIntegration = Boolean(cardIntegrationId || walletIntegrationId || instapayIntegrationId);
  const paymobReady = provider === 'paymob' && Boolean(secretKey && publicKey && paymobHasAnyIntegration);
  const configured = kashierReady || paymobReady;

  const methods = {
    card: configured && enableCard && (provider === 'kashier' || Boolean(cardIntegrationId)),
    wallet: configured && enableWallet && (provider === 'kashier' || Boolean(walletIntegrationId)),
    instapay: configured && enableInstapay && (provider === 'kashier' || Boolean(instapayIntegrationId))
  };

  return {
    provider,
    mode,
    merchantId,
    apiKey,
    secretKey,
    publicKey,
    hmacSecret,
    cardIntegrationId,
    walletIntegrationId,
    instapayIntegrationId,
    enableCard,
    enableWallet,
    enableInstapay,
    hasApiKey: Boolean(apiKey),
    hasSecretKey: Boolean(secretKey),
    hasHmacSecret: Boolean(hmacSecret),
    envConfigured,
    configured,
    methods
  };
}

export function stripPaymentSecrets(settings: any) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };
  delete copy.payment_gateway_api_key;
  delete copy.payment_gateway_secret_key;
  delete copy.payment_gateway_hmac_secret;
  return copy;
}

export function toPublicPaymentGatewayState(settings?: any) {
  const cfg = resolvePaymentGatewayConfig(settings);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    configured: cfg.configured,
    methods: cfg.methods
  };
}

export function toAdminPaymentGatewayState(settings?: any) {
  const cfg = resolvePaymentGatewayConfig(settings);
  return {
    provider: cfg.provider,
    mode: cfg.mode,
    merchant_id: cfg.merchantId,
    public_key: cfg.publicKey,
    card_integration_id: cfg.cardIntegrationId,
    wallet_integration_id: cfg.walletIntegrationId,
    instapay_integration_id: cfg.instapayIntegrationId,
    enable_card: cfg.enableCard,
    enable_wallet: cfg.enableWallet,
    enable_instapay: cfg.enableInstapay,
    has_api_key: cfg.hasApiKey,
    has_secret_key: cfg.hasSecretKey,
    has_hmac_secret: cfg.hasHmacSecret,
    env_configured: cfg.envConfigured,
    configured: cfg.configured,
    methods: cfg.methods
  };
}

export function shouldRouteOrderToGateway(paymentMethod: string, settings?: any): boolean {
  const cfg = resolvePaymentGatewayConfig(settings);
  if (!cfg.configured) return false;
  const normalized = normalizeGatewayMethod(paymentMethod);
  if (normalized === 'card') return cfg.methods.card;
  if (normalized === 'wallet') return cfg.methods.wallet;
  if (normalized === 'instapay') return cfg.methods.instapay;
  return false;
}

export function buildKashierOrderHash(params: {
  merchantId: string;
  orderId: string;
  amount: string;
  currency?: string;
  apiKey: string;
}): string {
  const currency = params.currency || 'EGP';
  const path = `/?payment=${params.merchantId}.${params.orderId}.${params.amount}.${currency}`;
  return createHmac('sha256', params.apiKey).update(path).digest('hex');
}

function safeHexEqual(a: string, b: string): boolean {
  const left = String(a || '').trim().toLowerCase();
  const right = String(b || '').trim().toLowerCase();
  if (!left || left.length !== right.length || !/^[a-f0-9]+$/.test(left) || !/^[a-f0-9]+$/.test(right)) {
    return false;
  }
  return timingSafeEqual(Buffer.from(left, 'hex'), Buffer.from(right, 'hex'));
}

const KASHIER_REDIRECT_IGNORED_KEYS = new Set(['signature', 'mode', 'provider', 'payment_hint']);
const KASHIER_REDIRECT_FIXED_FIELDS = [
  'paymentStatus',
  'cardDataToken',
  'maskedCard',
  'merchantOrderId',
  'orderId',
  'cardBrand',
  'orderReference',
  'transactionId',
  'amount',
  'currency'
] as const;

export function verifyKashierRedirectSignature(query: Record<string, any>, apiKey: string): boolean {
  const signature = String(query?.signature || '').trim();
  if (!signature || !apiKey) return false;

  const entries = Object.entries(query).filter(
    ([key, val]) => !KASHIER_REDIRECT_IGNORED_KEYS.has(key) && val !== undefined && val !== null
  );
  const dynamicRaw = entries.map(([k, v]) => `${k}=${String(v)}`).join('&');
  const dynamicSorted = entries
    .slice()
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, v]) => `${k}=${String(v)}`)
    .join('&');
  const fixedWithNull = KASHIER_REDIRECT_FIXED_FIELDS.map(f => {
    const val = query?.[f];
    return `${f}=${val !== undefined && val !== null && val !== '' ? String(val) : 'null'}`;
  }).join('&');

  const candidates = new Set([dynamicRaw, dynamicSorted, fixedWithNull].filter(Boolean));
  for (const candidate of candidates) {
    const computed = createHmac('sha256', apiKey).update(candidate).digest('hex');
    if (safeHexEqual(computed, signature)) return true;
  }
  return false;
}

export function verifyKashierWebhookSignature(body: any, headerSig: string, apiKey: string): boolean {
  if (!headerSig || !apiKey || !body?.data || !Array.isArray(body?.data?.signatureKeys)) return false;
  const rawKeys = body.data.signatureKeys.map((k: any) => String(k));
  const sortedKeys = rawKeys.slice().sort();
  const buildParts = (keys: string[], encode: boolean) =>
    keys
      .map((key: string) => {
        const val = String(body.data[key] ?? '');
        return `${key}=${encode ? encodeURIComponent(val) : val}`;
      })
      .join('&');

  const candidates = new Set(
    [
      buildParts(sortedKeys, false),
      buildParts(sortedKeys, true),
      buildParts(rawKeys, false),
      buildParts(rawKeys, true)
    ].filter(Boolean)
  );
  for (const candidate of candidates) {
    const computed = createHmac('sha256', apiKey).update(candidate).digest('hex');
    if (safeHexEqual(computed, headerSig)) return true;
  }
  return false;
}

function cleanText(val: unknown): string {
  const s = String(val ?? '').trim();
  if (!s || /^(null|undefined|n\/a)$/i.test(s)) return '';
  return s;
}

const KASHIER_FAILURE_REASON_MAP: Record<string, string> = {
  DECLINED: 'تم رفض العملية من البنك المُصدر (يرجى مراجعة الرصيد أو تفعيل الشراء أونلاين)',
  DO_NOT_HONOR: 'رفض البنك المُصدر إتمام العملية (Do Not Honor — راجع البنك أو فعّل الدفع الإلكتروني)',
  INSUFFICIENT_FUNDS: 'الرصيد غير كافٍ في البطاقة أو المحفظة',
  EXPIRED_CARD: 'البطاقة المستخدمة منتهية الصلاحية',
  INVALID_CARD: 'بيانات البطاقة غير صحيحة',
  INVALID_CARD_NUMBER: 'رقم البطاقة غير صحيح',
  INVALID_CVV: 'رمز الأمان (CVV) غير صحيح',
  TIMED_OUT: 'انتهت مهلة الدفع أو لم يتم إدخال كود التحقق (OTP) في الوقت المحدد',
  TIMEOUT: 'انتهت مهلة إتمام الدفع',
  AUTHENTICATION_FAILED: 'فشل التحقق الثنائي (3D Secure / OTP)',
  '3DS_FAILED': 'فشل التحقق الثنائي (3D Secure / OTP)',
  CANCELLED: 'ألغى العميل عملية الدفع قبل إتمامها',
  USER_CANCELLED: 'ألغى العميل عملية الدفع',
  RESTRICTED_CARD: 'البطاقة مقيدة أو غير مفعلة للشراء أونلاين',
  LOST_CARD: 'بطاقة مُبلغ عنها كمفقودة',
  STOLEN_CARD: 'بطاقة مُبلغ عنها كمسروقة',
  FRAUD_SUSPECTED: 'تم حظر العملية للاشتباه الأمني من نظام البنك',
  SECURITY_VIOLATION: 'فشل التحقق الأمني أو CVV غير مطابق',
  EXCEEDS_WITHDRAWAL_LIMIT: 'تجاوز الحد الأقصى اليومي للشراء على البطاقة',
  TRANSACTION_NOT_PERMITTED: 'نوع المعاملة غير مسموح على هذه البطاقة (أو الشراء أونلاين مغلق)',
  ISSUER_UNAVAILABLE: 'البنك المُصدر للبطاقة غير متاح حالياً — حاول لاحقاً',
  ACQUIRER_SYSTEM_ERROR: 'خطأ مؤقت من شبكة البنك — يُنصح بإعادة المحاولة',
  UNSPECIFIED_FAILURE: 'فشل غير محدد من بوابة الدفع',
  FAILURE: 'فشلت عملية الدفع',
  '05': 'رفض البنك المُصدر (05 Do Not Honor — قد يكون بسبب الرصيد أو غلق الشراء أونلاين)',
  '14': 'رقم البطاقة غير صحيح (14)',
  '41': 'البطاقة مُبلغ عن فقدانها (41)',
  '43': 'البطاقة مُبلغ عن سرقتها (43)',
  '51': 'الرصيد غير كافٍ في البطاقة (51 Insufficient Funds)',
  '54': 'البطاقة منتهية الصلاحية (54 Expired Card)',
  '55': 'الرقم السري أو كود التحقق غير صحيح (55)',
  '57': 'المعاملة غير مسموحة على هذه البطاقة — فعّل الشراء أونلاين من البنك (57)',
  '59': 'رفض أمني من البنك المُصدر (59)',
  '61': 'تجاوز الحد الأقصى للمبلغ المسموح به يومياً على البطاقة (61)',
  '62': 'بطاقة مقيدة الاستخدام (62)',
  '63': 'انتهاك أمني أو CVV خاطئ (63)',
  '65': 'تجاوز عدد محاولات الشراء المسموح بها (65)',
  '75': 'تجاوز محاولات إدخال OTP الخاطئة (75)',
  '91': 'بنك المُصدر غير متاح حالياً للرد (91)',
  '96': 'عطل فني مؤقت في شبكة البنك (96)'
};

async function fetchKashierTransactionDetails(
  gatewayTxnId: string,
  cfg: ResolvedGatewayConfig,
  fetchImpl: typeof fetch
): Promise<Record<string, any> | null> {
  if (!gatewayTxnId || !cfg.secretKey || cfg.provider !== 'kashier') return null;
  const base = cfg.mode === 'live' ? 'https://api.kashier.io' : 'https://test-api.kashier.io';
  try {
    const res = await fetchImpl(`${base}/v2/aggregator/transactions/${encodeURIComponent(gatewayTxnId)}`, {
      method: 'GET',
      headers: { Authorization: cfg.secretKey },
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    const json: any = await res.json().catch(() => null);
    return json?.body && typeof json.body === 'object' ? json.body : json && typeof json === 'object' ? json : null;
  } catch {
    return null;
  }
}

function extractKashierFailureInfo(
  source: Record<string, any>,
  extraTx: Record<string, any> | null,
  cfgMode: PaymentGatewayMode,
  fallbackFailedHint = false
) {
  const tx = extraTx || {};
  const sof = tx.sourceOfFunds && typeof tx.sourceOfFunds === 'object' ? tx.sourceOfFunds : {};
  const pcc = tx.pcc && typeof tx.pcc === 'object' ? tx.pcc : {};

  const responseCode =
    cleanText(tx.transactionResponseCode) ||
    cleanText(source?.transactionResponseCode) ||
    cleanText(tx.gatewayCode) ||
    cleanText(tx.acquirerResponseCode) ||
    cleanText(tx.pccResponseCode) ||
    cleanText(source?.responseCode) ||
    cleanText(source?.kashierResponseCode) ||
    '';

  const pickLang = (obj: any, lang: 'ar' | 'en') =>
    typeof obj === 'object' && obj ? cleanText(obj[lang]) : '';
  const msgObj = tx.transactionResponseMessage || source?.transactionResponseMessage || tx.messages || source?.messages;
  const gatewayMessageAr =
    pickLang(msgObj, 'ar') ||
    cleanText(typeof msgObj === 'string' ? msgObj : '') ||
    cleanText(tx.reason || source?.failureReason || source?.reason || tx.error?.cause || source?.error?.cause || source?.message || '');
  const gatewayMessageEn =
    pickLang(msgObj, 'en') ||
    cleanText(tx.error?.cause || tx.reason || '');

  const mappedAr = responseCode ? KASHIER_FAILURE_REASON_MAP[responseCode.toUpperCase()] || '' : '';
  let failureReason = '';
  if (mappedAr && gatewayMessageAr && mappedAr !== gatewayMessageAr) {
    failureReason = `${mappedAr} (${gatewayMessageAr})`;
  } else {
    failureReason = mappedAr || gatewayMessageAr || gatewayMessageEn || (responseCode ? `رمز الرفض: ${responseCode}` : '');
  }
  if (!failureReason && fallbackFailedHint) {
    failureReason = 'تم رفض العملية أو إلغاؤها من صفحة الدفع.';
  }

  const brand = cleanText(sof.cardBrand || source?.cardBrand || tx.method || source?.method);
  const masked = cleanText(
    sof.maskedCard ||
      sof.extendedMaskedCard ||
      source?.maskedCard ||
      sof.payerAddress ||
      sof.ipa ||
      sof.walletNumber ||
      sof.mobileNumber ||
      source?.payerAddress ||
      source?.walletNumber
  );
  const cardInfo = [brand, masked ? `(${masked})` : ''].filter(Boolean).join(' ') || undefined;
  const cardHolder = cleanText(sof.cardHolderName || source?.cardHolderName) || undefined;
  const expMonth = cleanText(sof.expiryMonth);
  const expYear = cleanText(sof.expiryYear);
  const cardExpiry = expMonth && expYear ? `${expMonth}/${expYear}` : undefined;
  const acquirerInfo =
    [cleanText(tx.provider).toUpperCase(), cleanText(pcc.financial_institution).toUpperCase()].filter(Boolean).join(' / ') ||
    undefined;
  const kashierOrderRef = cleanText(tx.order?.orderReference || source?.orderReference) || undefined;
  const clientIp = cleanText(tx.metaData?.termsAndConditions?.ip) || undefined;

  let diagnosticHint = '';
  if (mappedAr) {
    diagnosticHint = mappedAr;
  } else if (cfgMode === 'test' && (!responseCode || /خطأ عام|General Error/i.test(`${gatewayMessageAr} ${gatewayMessageEn}`))) {
    diagnosticHint = `بوابة ${acquirerInfo || 'كاشير'} في وضع Test لا تفحص الرصيد البنكي الحقيقي وترجع رداً عاماً للبطاقات الحقيقية؛ عند التشغيل الفعلي (Live) أو استخدام كروت اختبار كاشير يظهر كود البنك التفصيلي (مثل نفاد الرصيد 51 أو رفض البنك 05).`;
  } else if (!responseCode) {
    diagnosticHint = 'لم يُرجع مُصدر البطاقة كود خطأ رقمي — راجع حالة البطاقة/الرصيد وتفعيل الشراء أونلاين أو سجل المعاملة في لوحة كاشير.';
  }

  return {
    responseCode,
    failureReason,
    gatewayMessageEn,
    diagnosticHint,
    cardInfo,
    cardHolder,
    cardExpiry,
    acquirerInfo,
    kashierOrderRef,
    clientIp
  };
}

const PAYMOB_HMAC_FIELDS = [
  'amount_cents',
  'created_at',
  'currency',
  'error_occured',
  'has_parent_transaction',
  'id',
  'integration_id',
  'is_3d_secure',
  'is_auth',
  'is_capture',
  'is_refunded',
  'is_standalone_payment',
  'is_voided',
  'order.id',
  'owner',
  'pending',
  'source_data.pan',
  'source_data.sub_type',
  'source_data.type',
  'success'
];

export function verifyPaymobHmac(obj: Record<string, any>, hmacHeaderOrQuery: string, hmacSecret: string): boolean {
  if (!obj || !hmacHeaderOrQuery || !hmacSecret) return false;
  const concatenated = PAYMOB_HMAC_FIELDS.map(path => {
    const parts = path.split('.');
    let cur: any = obj;
    for (const part of parts) cur = cur?.[part];
    if (cur === undefined || cur === null) return '';
    return String(cur);
  }).join('');
  const computed = createHmac('sha512', hmacSecret).update(concatenated).digest('hex');
  return safeHexEqual(computed, hmacHeaderOrQuery);
}

export async function ensurePaymentTransactionsTable(sql: any) {
  await sql.query(`
    CREATE TABLE IF NOT EXISTS payment_transactions (
      id VARCHAR(120) PRIMARY KEY,
      order_id VARCHAR(120) NOT NULL,
      order_number VARCHAR(120) NOT NULL,
      provider VARCHAR(40) NOT NULL,
      payment_method VARCHAR(40) NOT NULL,
      amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      currency VARCHAR(12) NOT NULL DEFAULT 'EGP',
      status VARCHAR(30) NOT NULL DEFAULT 'pending',
      gateway_reference VARCHAR(200),
      failure_reason TEXT,
      response_code VARCHAR(80),
      raw_payload JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS failure_reason TEXT;`).catch(() => {});
  await sql.query(`ALTER TABLE payment_transactions ADD COLUMN IF NOT EXISTS response_code VARCHAR(80);`).catch(() => {});
}

export function resolveRequestOrigin(req: any, fallbackOrigin = 'https://qamar-fragrances.vercel.app'): string {
  const host = String(req?.headers?.['x-forwarded-host'] || req?.headers?.host || '').trim();
  if (!host) return fallbackOrigin;
  const proto = String(req?.headers?.['x-forwarded-proto'] || (/^(localhost|127\.0\.0\.1)(:|$)/i.test(host) ? 'http' : 'https')).trim();
  return `${proto}://${host}`;
}

export function normalizeBaseOrderNumber(rawOrderNumber: string): string {
  return cleanText(rawOrderNumber).replace(/--TRY-[A-Za-z0-9]+$/i, '');
}

function getRetryTokenSecret(settings?: any): string {
  const cfg = resolvePaymentGatewayConfig(settings);
  if (cfg.apiKey) return cfg.apiKey;
  if (cfg.secretKey) return cfg.secretKey;
  return resolveRuntimeSecret(['SESSION_SECRET', 'SHIELD_SECRET']);
}

export function buildRetryPaymentToken(orderNumber: string, customerPhone: string, settings?: any): string {
  const baseOrder = normalizeBaseOrderNumber(orderNumber).toUpperCase();
  const normPhone = normalizePhone(String(customerPhone || '')) || 'guest';
  if (!baseOrder) return '';
  return createHmac('sha256', getRetryTokenSecret(settings))
    .update(`retry:${baseOrder}:${normPhone}`)
    .digest('hex')
    .slice(0, 32);
}

export function verifyRetryPaymentToken(
  orderNumber: string,
  customerPhone: string,
  token: string,
  settings?: any
): boolean {
  const cleanTok = String(token || '').trim().toLowerCase();
  if (!cleanTok || !orderNumber) return false;
  const expectedWithPhone = buildRetryPaymentToken(orderNumber, customerPhone, settings);
  if (expectedWithPhone && safeHexEqual(cleanTok, expectedWithPhone)) return true;
  const expectedGuestFallback = buildRetryPaymentToken(orderNumber, '', settings);
  return Boolean(expectedGuestFallback && safeHexEqual(cleanTok, expectedGuestFallback));
}

export function buildRetryPaymentUrl(
  baseUrl: string,
  orderNumber: string,
  customerPhone: string,
  settings?: any
): string {
  const cleanBase = String(baseUrl || 'https://qamar-fragrances.vercel.app').replace(/\/+$/, '');
  const baseOrder = normalizeBaseOrderNumber(orderNumber);
  const token = buildRetryPaymentToken(baseOrder, customerPhone, settings);
  return `${cleanBase}/api/payment-callback?action=retry&order=${encodeURIComponent(baseOrder)}&token=${token}`;
}

export async function createGatewayCheckoutSession(
  sql: any,
  params: {
    order: any;
    baseUrl: string;
    settings?: any;
    successPathPrefix?: string;
    isRetry?: boolean;
    fetchFn?: typeof fetch;
  }
): Promise<{
  provider: PaymentGatewayProvider;
  mode: PaymentGatewayMode;
  checkoutUrl: string;
  transactionId: string;
}> {
  const cfg = resolvePaymentGatewayConfig(params.settings);
  if (!cfg.configured || cfg.provider === 'none') {
    throw new Error('بوابة الدفع الإلكتروني غير مفعلة بعد.');
  }

  const normalizedMethod = normalizeGatewayMethod(params.order?.payment_method);
  const amountNum = Number(params.order?.total || 0);
  if (!Number.isFinite(amountNum) || amountNum <= 0) {
    throw new Error('قيمة الطلب غير صالحة لبدء الدفع الإلكتروني.');
  }

  const txnId = `txn-${Date.now()}-${randomBytes(4).toString('hex')}`;
  const orderNumber = normalizeBaseOrderNumber(String(params.order.order_number || params.order.id));
  const gatewayOrderNumber = params.isRetry
    ? `${orderNumber}--TRY-${randomBytes(3).toString('hex').toUpperCase()}`
    : orderNumber;
  const orderId = String(params.order.id || orderNumber);
  const amountFixed = amountNum.toFixed(2);
  const cleanBase = params.baseUrl.replace(/\/+$/, '');
  const callbackBase = `${cleanBase}/api/payment-callback`;
  const fetchImpl = params.fetchFn || fetch;

  await ensurePaymentTransactionsTable(sql).catch(() => {});

  if (cfg.provider === 'kashier') {
    const kashierMethodMap: Record<'card' | 'wallet' | 'instapay' | 'cod', string> = {
      card: 'card',
      wallet: 'wallet',
      instapay: 'instapay',
      cod: 'card'
    };
    const allowedMethods = kashierMethodMap[normalizedMethod] || 'card';
    const merchantRedirect = `${callbackBase}?provider=kashier`;
    const failureRedirect = `${callbackBase}?provider=kashier&payment_hint=failed`;
    const serverWebhook = `${callbackBase}?provider=kashier`;
    const hash = buildKashierOrderHash({
      merchantId: cfg.merchantId,
      orderId: gatewayOrderNumber,
      amount: amountFixed,
      currency: 'EGP',
      apiKey: cfg.apiKey
    });

    let checkoutUrl = '';
    let gatewayReference = hash;
    let sessionRaw: any = null;

    // Prefer Kashier v3 Payment Sessions when Secret Key is present (embeds serverWebhook per session)
    if (cfg.secretKey) {
      const sessionEndpoint =
        cfg.mode === 'live'
          ? 'https://api.kashier.io/v3/payment/sessions'
          : 'https://test-api.kashier.io/v3/payment/sessions';
      try {
        const sessionRes = await fetchImpl(sessionEndpoint, {
          method: 'POST',
          headers: {
            Authorization: cfg.secretKey,
            'api-key': cfg.apiKey,
            'Content-Type': 'application/json'
          },
          body: JSON.stringify({
            amount: amountFixed,
            currency: 'EGP',
            order: gatewayOrderNumber,
            merchantId: cfg.merchantId,
            type: 'one-time',
            allowedMethods,
            merchantRedirect,
            failureRedirect: true,
            serverWebhook,
            display: 'ar',
            metaData: { merchantOrderNumber: orderNumber, isRetry: Boolean(params.isRetry) },
            customer: {
              email: /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(params.order.customer_email || '').trim())
                ? String(params.order.customer_email).trim()
                : 'customer@qamar-fragrances.com',
              reference: String(params.order.customer_id || params.order.customer_phone || orderNumber).trim()
            }
          }),
          signal: AbortSignal.timeout(8000)
        });
        const sessionData: any = await sessionRes.json().catch(() => ({}));
        const sessionUrl = String(sessionData?.sessionUrl || sessionData?.data?.sessionUrl || '').trim();
        if (sessionRes.ok && sessionUrl) {
          checkoutUrl = sessionUrl;
          gatewayReference = String(sessionData?._id || sessionData?.id || hash);
          sessionRaw = sessionData;
        }
      } catch {
        // Fallback to signed Kashier HPP URL below
      }
    }

    if (!checkoutUrl) {
      const sp = new URLSearchParams({
        merchantId: cfg.merchantId,
        orderId: gatewayOrderNumber,
        amount: amountFixed,
        currency: 'EGP',
        hash,
        mode: cfg.mode,
        merchantRedirect,
        failureRedirect,
        serverWebhook,
        allowedMethods,
        display: 'ar',
        type: 'external'
      });
      checkoutUrl = `https://checkout.kashier.io/?${sp.toString()}`;
    }

    await sql`
      INSERT INTO payment_transactions (id, order_id, order_number, provider, payment_method, amount, currency, status, gateway_reference, raw_payload)
      VALUES (${txnId}, ${orderId}, ${orderNumber}, 'kashier', ${String(params.order.payment_method)}, ${amountNum}, 'EGP', 'pending', ${gatewayReference}, ${sessionRaw ? JSON.stringify(sessionRaw) : null}::jsonb);
    `.catch(() => {});
    return { provider: 'kashier', mode: cfg.mode, checkoutUrl, transactionId: txnId };
  }

  // Paymob Intention API v1
  const integrationIdRaw =
    normalizedMethod === 'wallet'
      ? cfg.walletIntegrationId || cfg.cardIntegrationId
      : normalizedMethod === 'instapay'
        ? cfg.instapayIntegrationId || cfg.cardIntegrationId
        : cfg.cardIntegrationId;
  const integrationId = Number(integrationIdRaw);
  if (!Number.isFinite(integrationId) || integrationId <= 0) {
    throw new Error('معرّف التكامل (Paymob Integration ID) غير مضبوط لطريقة الدفع المختارة.');
  }

  const fullName = String(params.order.customer_name || 'Customer').trim();
  const [firstName, ...restName] = fullName.split(/\s+/);
  const lastName = restName.join(' ') || firstName || 'Customer';

  const res = await fetchImpl('https://accept.paymob.com/v1/intention/', {
    method: 'POST',
    headers: {
      Authorization: `Token ${cfg.secretKey}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      amount: Math.round(amountNum * 100),
      currency: 'EGP',
      payment_methods: [integrationId],
      billing_data: {
        first_name: firstName,
        last_name: lastName,
        phone_number: String(params.order.customer_phone || '01000000000'),
        email: String(params.order.customer_email || 'customer@store.eg'),
        street: String(params.order.address_details || 'NA'),
        city: String(params.order.city || params.order.governorate || 'Mansoura'),
        state: String(params.order.governorate || 'Dakahlia'),
        country: 'EG',
        apartment: 'NA',
        floor: 'NA',
        building: 'NA'
      },
      special_reference: gatewayOrderNumber,
      notification_url: `${callbackBase}?provider=paymob`,
      redirection_url: `${callbackBase}?provider=paymob`
    }),
    signal: AbortSignal.timeout(8000)
  });
  const data: any = await res.json().catch(() => ({}));
  if (!res.ok || !data?.client_secret) {
    throw new Error(data?.detail || data?.message || 'تعذر إنشاء جلسة الدفع عبر Paymob.');
  }

  const checkoutUrl = `https://accept.paymob.com/unifiedcheckout/?publicKey=${encodeURIComponent(cfg.publicKey)}&clientSecret=${encodeURIComponent(data.client_secret)}`;
  await sql`
    INSERT INTO payment_transactions (id, order_id, order_number, provider, payment_method, amount, currency, status, gateway_reference, raw_payload)
    VALUES (${txnId}, ${orderId}, ${orderNumber}, 'paymob', ${String(params.order.payment_method)}, ${amountNum}, 'EGP', 'pending', ${String(data.id || '')}, ${JSON.stringify(data)}::jsonb);
  `.catch(() => {});

  return { provider: 'paymob', mode: cfg.mode, checkoutUrl, transactionId: txnId };
}

async function hasRecentGatewayNotification(
  sql: any,
  orderNumber: string,
  notificationType: 'admin_payment_failed' | 'payment_failed_customer',
  gatewayTxnId: string
): Promise<boolean> {
  const dupRows = await sql`
    SELECT id FROM whatsapp_notifications
    WHERE order_number = ${orderNumber}
      AND notification_type = ${notificationType}
      AND (
        (NULLIF(${gatewayTxnId}, '') IS NOT NULL AND message_text LIKE '%' || ${gatewayTxnId} || '%')
        OR created_at > NOW() - INTERVAL '90 seconds'
      )
    LIMIT 1;
  `.catch(() => []);
  if (Array.isArray(dupRows) && dupRows.length > 0) return true;
  if (notificationType === 'admin_payment_failed') {
    const emailDupRows = await sql`
      SELECT id FROM email_notifications
      WHERE order_number = ${orderNumber}
        AND notification_type = ${notificationType}
        AND (
          (NULLIF(${gatewayTxnId}, '') IS NOT NULL AND message_body LIKE '%' || ${gatewayTxnId} || '%')
          OR created_at > NOW() - INTERVAL '90 seconds'
        )
      LIMIT 1;
    `.catch(() => []);
    if (Array.isArray(emailDupRows) && emailDupRows.length > 0) return true;
  }
  return false;
}

export async function retryGatewayPaymentForOrder(
  sql: any,
  params: {
    orderNumber: string;
    token?: string;
    phone?: string;
    userEmail?: string;
    baseUrl: string;
    settings?: any;
    fetchFn?: typeof fetch;
  }
): Promise<{
  ok: boolean;
  status: number;
  checkoutUrl?: string;
  orderNumber?: string;
  alreadyPaid?: boolean;
  error?: string;
}> {
  const baseOrder = normalizeBaseOrderNumber(String(params.orderNumber || '').replace(/^#/, '')).toUpperCase();
  if (!/^QMR-[A-Z0-9-]{4,80}$/.test(baseOrder)) {
    return { ok: false, status: 400, error: 'رقم الطلب غير صالح.' };
  }

  const rows = await sql`SELECT * FROM orders WHERE upper(order_number) = ${baseOrder} LIMIT 1;`.catch(() => []);
  if (!rows?.[0]) {
    return { ok: false, status: 404, error: 'لم يتم العثور على هذا الطلب.' };
  }
  const ord = mapRowToOrder(rows[0]);

  const tokenOk = verifyRetryPaymentToken(ord.order_number, ord.customer_phone, params.token || '', params.settings);
  const phoneOk = Boolean(
    params.phone && normalizePhone(params.phone) && normalizePhone(params.phone) === normalizePhone(ord.customer_phone)
  );
  const emailOk = Boolean(
    params.userEmail && ord.customer_email && params.userEmail.toLowerCase() === ord.customer_email.toLowerCase()
  );
  if (!tokenOk && !phoneOk && !emailOk) {
    return { ok: false, status: 403, error: 'غير مصرح بإعادة محاولة الدفع لهذا الطلب. تأكد من رقم الهاتف أو افتح الرابط المرسل لك.' };
  }

  if (ord.payment_status === 'paid' || ord.payment_status === 'verified') {
    return { ok: false, status: 409, orderNumber: ord.order_number, alreadyPaid: true, error: 'تم سداد هذا الطلب بالفعل!' };
  }
  if (ord.order_status === 'cancelled') {
    return { ok: false, status: 400, orderNumber: ord.order_number, error: 'لا يمكن إعادة دفع طلب ملغي.' };
  }

  const cfg = resolvePaymentGatewayConfig(params.settings);
  if (!cfg.configured || cfg.provider === 'none') {
    return { ok: false, status: 400, orderNumber: ord.order_number, error: 'بوابة الدفع الإلكتروني غير مفعلة حالياً.' };
  }

  const desiredMethod = normalizeGatewayMethod(ord.payment_method);
  let retryMethod = ord.payment_method;
  if (desiredMethod === 'cod' || !(cfg.methods as any)[desiredMethod]) {
    if (cfg.methods.card) retryMethod = 'card';
    else if (cfg.methods.wallet) retryMethod = 'vodafone_cash';
    else if (cfg.methods.instapay) retryMethod = 'instapay';
    else return { ok: false, status: 400, orderNumber: ord.order_number, error: 'لا توجد وسيلة دفع أونلاين مفعلة حالياً.' };
  }

  try {
    const session = await createGatewayCheckoutSession(sql, {
      order: { ...ord, payment_method: retryMethod },
      baseUrl: params.baseUrl,
      settings: params.settings,
      isRetry: true,
      fetchFn: params.fetchFn
    });
    return { ok: true, status: 200, checkoutUrl: session.checkoutUrl, orderNumber: ord.order_number };
  } catch (err: any) {
    return { ok: false, status: 500, orderNumber: ord.order_number, error: err?.message || 'تعذر إنشاء رابط الدفع الجديد.' };
  }
}

async function dispatchAdminGatewayAlerts(params: {
  sql: any;
  settings: any;
  type: 'admin_payment_success' | 'admin_payment_failed';
  order: any;
  meta: GatewayTransactionMeta;
  baseUrl?: string;
  dispatchWhatsApp: typeof dispatchWhatsAppViaCrm;
  dispatchEmail?: (params: any) => Promise<any>;
  fetchFn?: typeof fetch;
}) {
  const crm = resolveCrmConfig(params.settings);
  if (!crm.shouldAutoSend(params.type)) return;
  const emailCfg = resolveEmailConfig(params.settings);
  const shouldWa = crm.configured && crm.adminAlertRecipients.length > 0;
  const shouldEmail =
    emailCfg.mirrorAdminWhatsApp &&
    emailCfg.adminRecipients.length > 0 &&
    (Boolean(params.dispatchEmail) || emailCfg.configured);
  if (!shouldWa && !shouldEmail) return;

  const metaWithBase: GatewayTransactionMeta = { ...params.meta, baseUrl: params.baseUrl || params.meta?.baseUrl };
  const text = buildServerOrderWhatsAppMessage(params.type, params.order, params.settings, undefined, metaWithBase);
  if (shouldWa) {
    for (const recipient of crm.adminAlertRecipients) {
      await params.dispatchWhatsApp(params.sql, {
        recipient,
        text,
        type: params.type,
        orderId: params.order?.id,
        orderNumber: params.order?.order_number,
        settings: params.settings
      }).catch(() => {});
    }
  }
  if (shouldEmail) {
    await dispatchAdminNotificationEmail(params.sql, {
      type: params.type,
      text,
      order: params.order,
      meta: params.meta,
      settings: params.settings,
      baseUrl: params.baseUrl,
      dispatchEmail: params.dispatchEmail,
      fetchFn: params.fetchFn
    }).catch(() => {});
  }
}

export async function processPaymentGatewayCallback(params: {
  sql: any;
  provider: string;
  method: string;
  query: Record<string, any>;
  body: any;
  headers: Record<string, any>;
  settings: any;
  baseUrl?: string;
  dispatchWhatsApp?: typeof dispatchWhatsAppViaCrm;
  dispatchEmail?: (params: any) => Promise<any>;
  fetchFn?: typeof fetch;
}): Promise<{
  verified: boolean;
  paid: boolean;
  pending: boolean;
  ping?: boolean;
  configured?: boolean;
  orderNumber: string;
  gatewayTxnId: string;
  retryToken?: string;
  responseCode?: string;
  failureReason?: string;
  error?: string;
}> {
  const cfg = resolvePaymentGatewayConfig(params.settings);
  const provider = String(params.provider || cfg.provider || '').toLowerCase();

  // Safe non-transactional webhook reachability ping (never modifies orders or sets verified/paid)
  const hasOrderOrPaymentFields = Boolean(
    params.body?.data?.merchantOrderId ||
      params.body?.data?.status ||
      params.body?.obj?.order ||
      params.query?.merchantOrderId ||
      params.query?.paymentStatus ||
      params.query?.merchant_order_id
  );
  if (
    params.method === 'POST' &&
    !hasOrderOrPaymentFields &&
    (params.body?.event === 'test' || params.body?.ping === true || !params.body || Object.keys(params.body).length === 0)
  ) {
    return {
      verified: false,
      paid: false,
      pending: false,
      ping: true,
      configured: cfg.configured,
      orderNumber: '',
      gatewayTxnId: ''
    };
  }

  let verified = false;
  let paid = false;
  let pending = false;
  let orderNumber = '';
  let gatewayTxnId = '';
  let responseCode = '';
  let failureReason = '';
  let gatewayMessageEn = '';
  let diagnosticHint = '';
  let cardInfo: string | undefined;
  let cardHolder: string | undefined;
  let cardExpiry: string | undefined;
  let acquirerInfo: string | undefined;
  let kashierOrderRef: string | undefined;
  let clientIp: string | undefined;
  let callbackAmount: number | string | undefined;
  let kashierCallbackSource: Record<string, any> = {};
  let extraKashierTx: Record<string, any> | null = null;

  if (provider === 'kashier') {
    if (params.method === 'POST' && params.body?.data) {
      const headerSig = String(params.headers?.['x-kashier-signature'] || '');
      verified = verifyKashierWebhookSignature(params.body, headerSig, cfg.apiKey);
      const d = params.body.data;
      kashierCallbackSource = d;
      orderNumber = cleanText(d.merchantOrderId);
      gatewayTxnId = cleanText(d.transactionId || d.kashierOrderId);
      callbackAmount = d.amount;
      const status = cleanText(d.status).toUpperCase();
      paid = verified && ['SUCCESS', 'CAPTURED', 'APPROVED', 'PAID'].includes(status);
      pending = verified && ['PENDING', 'IN_PROGRESS', 'INITIATED'].includes(status);
    } else {
      verified = verifyKashierRedirectSignature(params.query, cfg.apiKey);
      kashierCallbackSource = params.query || {};
      orderNumber = cleanText(params.query?.merchantOrderId);
      gatewayTxnId = cleanText(params.query?.transactionId || params.query?.orderReference);
      callbackAmount = params.query?.amount;
      const status = cleanText(params.query?.paymentStatus || (params.query?.payment_hint === 'failed' ? 'FAILURE' : '')).toUpperCase();
      paid = verified && ['SUCCESS', 'CAPTURED', 'APPROVED', 'PAID'].includes(status);
      pending = verified && ['PENDING', 'IN_PROGRESS', 'INITIATED'].includes(status);
    }
  } else if (provider === 'paymob') {
    const obj = params.method === 'POST' ? params.body?.obj || params.body : params.query;
    const hmacVal = String(params.query?.hmac || params.body?.hmac || '');
    if (params.method === 'GET' && params.query?.hmac) {
      const normalizedObj = {
        amount_cents: params.query.amount_cents,
        created_at: params.query.created_at,
        currency: params.query.currency,
        error_occured: params.query.error_occured,
        has_parent_transaction: params.query.has_parent_transaction,
        id: params.query.id,
        integration_id: params.query.integration_id,
        is_3d_secure: params.query.is_3d_secure,
        is_auth: params.query.is_auth,
        is_capture: params.query.is_capture,
        is_refunded: params.query.is_refunded,
        is_standalone_payment: params.query.is_standalone_payment,
        is_voided: params.query.is_voided,
        order: { id: params.query['order'] || params.query['order.id'] },
        owner: params.query.owner,
        pending: params.query.pending,
        source_data: {
          pan: params.query['source_data.pan'],
          sub_type: params.query['source_data.sub_type'],
          type: params.query['source_data.type']
        },
        success: params.query.success
      };
      verified = verifyPaymobHmac(normalizedObj, hmacVal, cfg.hmacSecret);
      orderNumber = String(params.query.merchant_order_id || params.query.special_reference || '');
      gatewayTxnId = String(params.query.id || '');
      if (params.query.amount_cents !== undefined) callbackAmount = Number(params.query.amount_cents) / 100;
      paid = verified && String(params.query.success) === 'true' && String(params.query.pending) !== 'true';
      pending = verified && String(params.query.pending) === 'true';
      responseCode = cleanText(params.query.txn_response_code);
      failureReason = paid || pending ? '' : cleanText(params.query['data.message']) || responseCode || 'تعذر إتمام الدفع عبر Paymob';
      cardInfo = [cleanText(params.query['source_data.sub_type']), cleanText(params.query['source_data.pan'])].filter(Boolean).join(' ') || undefined;
    } else if (obj) {
      verified = verifyPaymobHmac(obj, hmacVal, cfg.hmacSecret);
      orderNumber = String(obj?.order?.merchant_order_id || obj?.special_reference || '');
      gatewayTxnId = String(obj?.id || '');
      if (obj?.amount_cents !== undefined) callbackAmount = Number(obj.amount_cents) / 100;
      paid = verified && Boolean(obj?.success) && !obj?.pending;
      pending = verified && Boolean(obj?.pending);
      responseCode = cleanText(obj?.txn_response_code || obj?.data?.txn_response_code);
      failureReason = paid || pending ? '' : cleanText(obj?.data?.message) || responseCode || 'تعذر إتمام الدفع عبر Paymob';
      cardInfo = [cleanText(obj?.source_data?.sub_type), cleanText(obj?.source_data?.pan)].filter(Boolean).join(' ') || undefined;
    }
  } else {
    return { verified: false, paid: false, pending: false, orderNumber: '', gatewayTxnId: '', error: 'Unsupported provider' };
  }

  orderNumber = normalizeBaseOrderNumber(orderNumber);

  if (!verified || !orderNumber) {
    return { verified, paid: false, pending: false, orderNumber, gatewayTxnId, error: 'Signature verification failed' };
  }

  // Enrich verified Kashier callbacks via Transactions API (masked card, holder, expiry, acquirer bank, IP, full codes)
  if (provider === 'kashier') {
    const fetchImpl = params.fetchFn || fetch;
    if (cfg.secretKey && gatewayTxnId) {
      extraKashierTx = await fetchKashierTransactionDetails(gatewayTxnId, cfg, fetchImpl);
    }
    const info = extractKashierFailureInfo(kashierCallbackSource, extraKashierTx, cfg.mode, verified && !paid && !pending);
    responseCode = info.responseCode;
    failureReason = paid || pending ? '' : info.failureReason;
    gatewayMessageEn = info.gatewayMessageEn;
    diagnosticHint = info.diagnosticHint;
    cardInfo = info.cardInfo;
    cardHolder = info.cardHolder;
    cardExpiry = info.cardExpiry;
    acquirerInfo = info.acquirerInfo;
    kashierOrderRef = info.kashierOrderRef;
    clientIp = info.clientIp;
  }

  await ensurePaymentTransactionsTable(params.sql).catch(() => {});
  const txStatus = paid ? 'paid' : pending ? 'pending' : 'failed';
  const storedRawPayload = extraKashierTx
    ? { callback: params.method === 'POST' ? params.body : params.query, kashierTransaction: extraKashierTx }
    : params.method === 'POST'
      ? params.body
      : params.query;
  await params.sql`
    UPDATE payment_transactions
    SET status = ${txStatus}, gateway_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), gateway_reference),
        failure_reason = NULLIF(${failureReason}, ''),
        response_code = NULLIF(${responseCode}, ''),
        raw_payload = ${JSON.stringify(storedRawPayload)}::jsonb,
        updated_at = NOW()
    WHERE order_number = ${orderNumber};
  `.catch(() => {});

  const dispatch = params.dispatchWhatsApp || dispatchWhatsAppViaCrm;
  const crm = resolveCrmConfig(params.settings);
  let retryToken = '';
  const publicBase = String(params.baseUrl || process.env.PUBLIC_APP_URL || 'https://qamar-fragrances.vercel.app').replace(/\/+$/, '');

  const sharedAlertMeta = {
    gatewayProvider: provider,
    gatewayMode: cfg.mode,
    acquirerInfo,
    paymentReference: gatewayTxnId,
    kashierOrderRef,
    cardInfo,
    cardHolder,
    cardExpiry,
    responseCode,
    failureReason,
    gatewayMessageEn,
    diagnosticHint,
    clientIp
  };

  if (paid) {
    const rows = await params.sql`
      UPDATE orders
      SET payment_status = 'paid',
          payment_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), payment_reference),
          status = CASE WHEN status = 'pending' THEN 'confirmed' ELSE status END,
          updated_at = NOW()
      WHERE upper(order_number) = ${orderNumber.toUpperCase()} AND payment_status NOT IN ('paid', 'verified')
      RETURNING *;
    `.catch(() => []);
    const updatedOrder = rows?.[0];

    if (!updatedOrder) {
      // Check whether the order was already marked paid earlier (idempotent webhook replay) vs missing completely (orphan payment!)
      const alreadyRows = await params.sql`
        SELECT id, payment_status FROM orders WHERE upper(order_number) = ${orderNumber.toUpperCase()} LIMIT 1;
      `.catch(() => []);
      if (!alreadyRows?.[0]) {
        const anomalyMsg = `تحذير حرج: تم تحصيل دفعة إلكترونية ناجحة عبر ${provider.toUpperCase()} (مرجع: ${gatewayTxnId || 'N/A'}، مبلغ: ${callbackAmount ?? 'غير معروف'} ج.م) لكن الطلب #${orderNumber} غير موجود في قاعدة البيانات!`;
        await recordSystemError(params.sql, {
          severity: 'critical',
          source: 'payment_callback:orphan_payment',
          message: anomalyMsg,
          context: { orderNumber, gatewayTxnId, provider, callbackAmount, cardInfo },
          alertAdmin: true,
          alertDedupKey: `orphan_pay:${orderNumber}:${gatewayTxnId}`,
          settings: params.settings,
          fetchFn: params.fetchFn
        }).catch(() => {});
        await logAudit({
          actorName: `Gateway (${provider})`,
          action: 'PAYMENT_ORPHAN_ANOMALY',
          entity: 'order',
          entityId: orderNumber,
          reason: anomalyMsg,
          after: { gatewayTxnId, provider, callbackAmount, cardInfo }
        }).catch(() => {});
        if (crm.configured && crm.adminAlertRecipients.length > 0) {
          for (const recipient of crm.adminAlertRecipients) {
            await dispatch(params.sql, {
              recipient,
              text: `🚨 ${anomalyMsg}`,
              type: 'admin_payment_failed',
              orderNumber,
              settings: params.settings
            }).catch(() => {});
          }
        }
        return {
          verified: true,
          paid: false,
          pending: false,
          orderNumber,
          gatewayTxnId,
          failureReason: 'تم استلام رد الدفع لكن لم يُعثر على الطلب المرتبط — تم إشعار الإدارة فوراً.'
        };
      }
    }

    if (updatedOrder) {
      const paidAmountNum = Number(callbackAmount);
      const expectedTotalNum = Number(updatedOrder.total || 0);
      if (
        callbackAmount !== undefined &&
        callbackAmount !== null &&
        callbackAmount !== '' &&
        Number.isFinite(paidAmountNum) &&
        expectedTotalNum > 0 &&
        Math.abs(paidAmountNum - expectedTotalNum) > 1.0
      ) {
        await params.sql`
          UPDATE orders SET payment_status = 'failed', updated_at = NOW() WHERE id = ${updatedOrder.id};
        `.catch(() => {});
        const mismatchMsg = `تنبيه مالي حرج: تباين في مبلغ الدفع للطلب #${orderNumber} — المدفوع (${paidAmountNum} ج.م) لا يطابق قيمة الطلب (${expectedTotalNum} ج.م)!`;
        await recordSystemError(params.sql, {
          severity: 'critical',
          source: 'payment_callback:amount_mismatch',
          message: mismatchMsg,
          context: { orderNumber, gatewayTxnId, provider, paidAmountNum, expectedTotalNum },
          alertAdmin: true,
          alertDedupKey: `amt_mismatch:${orderNumber}:${gatewayTxnId}`,
          settings: params.settings,
          fetchFn: params.fetchFn
        }).catch(() => {});
        await logAudit({
          actorName: `Gateway (${provider})`,
          action: 'PAYMENT_AMOUNT_MISMATCH',
          entity: 'order',
          entityId: orderNumber,
          reason: mismatchMsg,
          after: { gatewayTxnId, provider, paidAmountNum, expectedTotalNum }
        }).catch(() => {});
        if (crm.configured && crm.adminAlertRecipients.length > 0) {
          for (const recipient of crm.adminAlertRecipients) {
            await dispatch(params.sql, {
              recipient,
              text: `🚨 ${mismatchMsg}`,
              type: 'admin_payment_failed',
              orderId: updatedOrder.id,
              orderNumber,
              settings: params.settings
            }).catch(() => {});
          }
        }
        return {
          verified: true,
          paid: false,
          pending: false,
          orderNumber,
          gatewayTxnId,
          failureReason: 'قيمة الدفع المستلمة غير مطابقة لإجمالي الطلب — تم تنبيه الإدارة للمراجعة.'
        };
      }

      await logAudit({
        actorName: `Gateway (${provider})`,
        action: 'PAYMENT_VERIFIED_GATEWAY',
        entity: 'order',
        entityId: orderNumber,
        after: { payment_status: 'paid', gatewayTxnId, provider, cardInfo, acquirerInfo }
      }).catch(() => {});

      const ord = mapRowToOrder(updatedOrder);
      if (crm.configured && crm.shouldAutoSend('payment_verified') && (ord.customer_whatsapp || ord.customer_phone)) {
        await dispatch(params.sql, {
          recipient: ord.customer_whatsapp || ord.customer_phone,
          text: buildServerOrderWhatsAppMessage('payment_verified', ord, params.settings, undefined, { baseUrl: publicBase }),
          type: 'payment_verified',
          orderId: ord.id,
          orderNumber: ord.order_number,
          settings: params.settings
        }).catch(() => {});
      }

      await dispatchAdminGatewayAlerts({
        sql: params.sql,
        settings: params.settings,
        type: 'admin_payment_success',
        order: ord,
        meta: { ...sharedAlertMeta, amount: callbackAmount ?? ord.total },
        baseUrl: publicBase,
        dispatchWhatsApp: dispatch,
        dispatchEmail: params.dispatchEmail,
        fetchFn: params.fetchFn
      });
    }
  } else if (!pending) {
    const failedRows = await params.sql`
      UPDATE orders
      SET payment_status = 'failed',
          payment_reference = COALESCE(NULLIF(${gatewayTxnId}, ''), payment_reference),
          updated_at = NOW()
      WHERE upper(order_number) = ${orderNumber.toUpperCase()} AND payment_status NOT IN ('paid', 'verified')
      RETURNING *;
    `.catch(() => []);
    const existingOrderRow =
      failedRows?.[0] ||
      (await params.sql`SELECT * FROM orders WHERE upper(order_number) = ${orderNumber.toUpperCase()} LIMIT 1;`.catch(() => []))[0];
    const ord = existingOrderRow
      ? mapRowToOrder(existingOrderRow)
      : {
          order_number: orderNumber,
          customer_name: cardHolder || 'عميل بوابة الدفع',
          customer_phone: '',
          total: Number(callbackAmount || 0),
          payment_method: 'card' as const,
          payment_status: 'failed' as const
        };

    retryToken = buildRetryPaymentToken(ord.order_number, ord.customer_phone || '', params.settings);
    const retryPaymentUrl = buildRetryPaymentUrl(publicBase, ord.order_number, ord.customer_phone || '', params.settings);
    const failMeta: GatewayTransactionMeta = { ...sharedAlertMeta, retryPaymentUrl, amount: callbackAmount ?? ord.total, baseUrl: publicBase };

    await logAudit({
      actorName: `Gateway (${provider})`,
      action: 'PAYMENT_FAILED_GATEWAY',
      entity: 'order',
      entityId: orderNumber,
      reason: failureReason || responseCode || 'Payment failed',
      after: { payment_status: 'failed', gatewayTxnId, provider, responseCode, failureReason, cardInfo, acquirerInfo }
    }).catch(() => {});

    const emailCfg = resolveEmailConfig(params.settings);
    const canAlertAdminWa = crm.configured && crm.adminAlertRecipients.length > 0;
    const canAlertAdminEmail =
      emailCfg.mirrorAdminWhatsApp &&
      emailCfg.adminRecipients.length > 0 &&
      (Boolean(params.dispatchEmail) || emailCfg.configured);
    if (crm.shouldAutoSend('admin_payment_failed') && (canAlertAdminWa || canAlertAdminEmail)) {
      const alreadyAdminAlerted = await hasRecentGatewayNotification(params.sql, orderNumber, 'admin_payment_failed', gatewayTxnId);
      if (!alreadyAdminAlerted) {
        await dispatchAdminGatewayAlerts({
          sql: params.sql,
          settings: params.settings,
          type: 'admin_payment_failed',
          order: ord,
          meta: failMeta,
          baseUrl: publicBase,
          dispatchWhatsApp: dispatch,
          dispatchEmail: params.dispatchEmail,
          fetchFn: params.fetchFn
        });
      }
    }

    const customerPhoneTarget = (ord as any).customer_whatsapp || ord.customer_phone;
    if (crm.configured && crm.shouldAutoSend('payment_failed_customer') && customerPhoneTarget) {
      const alreadyCustAlerted = await hasRecentGatewayNotification(params.sql, orderNumber, 'payment_failed_customer', gatewayTxnId);
      if (!alreadyCustAlerted) {
        await dispatch(params.sql, {
          recipient: customerPhoneTarget,
          text: buildServerOrderWhatsAppMessage('payment_failed_customer', ord, params.settings, undefined, failMeta),
          type: 'payment_failed_customer',
          orderId: (ord as any).id,
          orderNumber: ord.order_number,
          settings: params.settings
        }).catch(() => {});
      }
    }
  }

  return { verified: true, paid, pending, orderNumber, gatewayTxnId, retryToken, responseCode, failureReason };
}
