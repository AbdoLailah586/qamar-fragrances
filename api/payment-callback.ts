import { database } from '../lib/session.js';
import { neonDb } from '../server/store.js';
import {
  processPaymentGatewayCallback,
  resolveRequestOrigin,
  retryGatewayPaymentForOrder
} from '../server/paymentGateway.js';

export default async function handler(req: any, res: any, deps?: any) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'GET' && req.method !== 'POST') {
    return res.status(405).json({ success: false, error: 'Method Not Allowed' });
  }

  const sql = deps?.sql || database();
  const store = deps?.store || neonDb;
  const reqUrl = new URL(req.url || '/api/payment-callback', 'http://localhost');
  const query: Record<string, any> = { ...Object.fromEntries(reqUrl.searchParams.entries()), ...(req.query || {}) };
  const body = typeof req.body === 'string' ? (() => { try { return JSON.parse(req.body); } catch { return {}; } })() : (req.body || {});
  const provider = String(query.provider || body?.provider || '').trim().toLowerCase();
  const baseUrl = resolveRequestOrigin(req);

  let settings: any = {};
  try {
    settings = (await store.getStoreSettings()) || {};
  } catch {
    settings = {};
  }

  // 1-click Retry Payment Link (sent via WhatsApp or OrderSuccess fallback)
  if (req.method === 'GET' && String(query.action || '').toLowerCase() === 'retry') {
    const orderNum = String(query.order || '').trim();
    const retryRes = await retryGatewayPaymentForOrder(sql, {
      orderNumber: orderNum,
      token: String(query.token || ''),
      baseUrl,
      settings,
      fetchFn: deps?.fetchFn
    });
    if (retryRes.ok && retryRes.checkoutUrl) {
      res.setHeader('Location', retryRes.checkoutUrl);
      return res.status(302).end();
    }
    const sp = new URLSearchParams();
    if (retryRes.orderNumber || orderNum) sp.set('order', retryRes.orderNumber || orderNum);
    sp.set('payment', retryRes.alreadyPaid ? 'paid' : 'failed');
    if (retryRes.error && !retryRes.alreadyPaid) sp.set('reason', retryRes.error.slice(0, 140));
    res.setHeader('Location', `/ar/order-success?${sp.toString()}`);
    return res.status(302).end();
  }

  const result = await processPaymentGatewayCallback({
    sql,
    provider: provider || String(settings?.payment_gateway_provider || ''),
    method: req.method,
    query,
    body,
    headers: req.headers || {},
    settings,
    baseUrl,
    dispatchWhatsApp: deps?.dispatchWhatsApp,
    dispatchEmail: deps?.dispatchEmail,
    fetchFn: deps?.fetchFn
  });

  if (req.method === 'POST') {
    if (result.ping) {
      return res.status(200).json({
        received: true,
        ping: true,
        configured: Boolean(result.configured),
        verified: false,
        paid: false
      });
    }
    return res.status(result.verified ? 200 : 400).json({
      received: true,
      verified: result.verified,
      paid: result.paid,
      order_number: result.orderNumber,
      failure_reason: result.failureReason || undefined
    });
  }

  const state = !result.verified
    ? 'unverified'
    : result.paid
      ? 'paid'
      : result.pending
        ? 'pending'
        : 'failed';
  const sp = new URLSearchParams();
  if (result.orderNumber) sp.set('order', result.orderNumber);
  sp.set('payment', state);
  if (!result.paid && !result.pending && result.failureReason) {
    sp.set('reason', result.failureReason.slice(0, 140));
  }
  if (!result.paid && result.retryToken) {
    sp.set('retry_token', result.retryToken);
  }
  res.setHeader('Location', `/ar/order-success?${sp.toString()}`);
  return res.status(302).end();
}
