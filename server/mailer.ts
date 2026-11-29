import { randomBytes } from 'node:crypto';
import {
  DEFAULT_ADMIN_ALERT_EMAIL,
  DEFAULT_DOMAIN_FROM_EMAIL,
  buildEnterpriseOtpEmail,
  maskEmailAddress,
  resolveEmailConfig,
  sendEmail,
  stripEmailSecrets,
  toAdminEmailState
} from '../lib/mailer.js';
import type { Order, StoreSettings, WhatsAppNotificationType } from '../src/types.js';
import type { GatewayTransactionMeta } from './whatsappCrm.js';
import { formatWhatsAppPhone } from './whatsappCrm.js';

export {
  DEFAULT_ADMIN_ALERT_EMAIL,
  DEFAULT_DOMAIN_FROM_EMAIL,
  buildEnterpriseOtpEmail,
  maskEmailAddress,
  resolveEmailConfig,
  sendEmail,
  stripEmailSecrets,
  toAdminEmailState
};

function escapeHtml(raw: unknown): string {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function ensureEmailNotificationsTable(sql: any) {
  await sql`
    CREATE TABLE IF NOT EXISTS email_notifications (
      id TEXT PRIMARY KEY,
      order_id TEXT,
      order_number TEXT,
      recipient_email TEXT NOT NULL,
      from_email TEXT,
      provider TEXT,
      notification_type TEXT NOT NULL,
      subject TEXT NOT NULL,
      message_body TEXT,
      status TEXT NOT NULL DEFAULT 'pending',
      error_message TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
  `;
}

export function buildAdminAlertEmailContent(params: {
  type: WhatsAppNotificationType | string;
  text: string;
  order?: Partial<Order> | null;
  meta?: GatewayTransactionMeta | null;
  settings?: Partial<StoreSettings> | null;
  baseUrl?: string;
}): { subject: string; text: string; html: string } {
  const order = params.order || {};
  const orderNumber = String(order.order_number || '').trim();
  const totalAmount = params.meta?.amount ?? order.total ?? '';
  const amountLabel = totalAmount !== '' && totalAmount !== undefined ? `${totalAmount} ج.م` : '';
  const customerName = String(order.customer_name || 'عميل').trim();
  const storeName = String(params.settings?.store_name_ar || 'قمر للعطور').trim();
  const siteUrl = (params.baseUrl || 'https://qamar-fragrances.com').replace(/\/$/, '');

  let badgeLabel = 'تنبيه إداري';
  let badgeBg = '#fe9931';
  let badgeColor = '#252a31';
  let subject = `إشعار إدارة ${storeName}${orderNumber ? ` — #${orderNumber}` : ''}`;

  if (params.type === 'admin_new_order') {
    badgeLabel = 'طلب جديد';
    badgeBg = '#252a31';
    badgeColor = '#fe9931';
    subject = `🛍️ طلب جديد #${orderNumber} — ${customerName}${amountLabel ? ` (${amountLabel})` : ''}`;
  } else if (params.type === 'admin_payment_success') {
    badgeLabel = 'دفع إلكتروني ناجح';
    badgeBg = '#065f46';
    badgeColor = '#ffffff';
    subject = `✅ تم الدفع أونلاين #${orderNumber}${amountLabel ? ` (${amountLabel})` : ''}`;
  } else if (params.type === 'admin_payment_failed') {
    badgeLabel = 'فشل دفع إلكتروني';
    badgeBg = '#991b1b';
    badgeColor = '#ffffff';
    const reason = params.meta?.failureReason ? ` — ${params.meta.failureReason}` : '';
    subject = `❌ فشل دفع #${orderNumber}${amountLabel ? ` (${amountLabel})` : ''}${reason}`;
  }

  const rawText = String(params.text || '').trim();
  const customerPhone = formatWhatsAppPhone(String((order as any).customer_whatsapp || order.customer_phone || ''));
  const waDirectUrl = customerPhone ? `https://wa.me/${customerPhone}` : '';
  const dynOrder = order as Record<string, any>;
  const mapsUrl =
    String(dynOrder.google_maps_url || '').trim() ||
    (typeof dynOrder.delivery_lat === 'number' && typeof dynOrder.delivery_lng === 'number'
      ? `https://www.google.com/maps?q=${dynOrder.delivery_lat},${dynOrder.delivery_lng}`
      : '');

  const formattedHtmlLines = rawText
    .split(/\r?\n/)
    .map((line) => {
      const escaped = escapeHtml(line).replace(/\*(.+?)\*/g, '<strong>$1</strong>');
      return escaped ? `<div style="margin:0 0 6px 0;line-height:1.7;">${escaped}</div>` : '<div style="height:8px;"></div>';
    })
    .join('');

  const orderDetailsAdminUrl = orderNumber
    ? `${siteUrl}/ar/admin?section=orders&order=${encodeURIComponent(orderNumber)}`
    : `${siteUrl}/ar/admin`;
  const buttonsHtml = [
    orderNumber
      ? `<a href="${escapeHtml(orderDetailsAdminUrl)}" style="display:inline-block;background:#fe9931;color:#252a31;text-decoration:none;font-weight:800;padding:10px 18px;border-radius:10px;font-size:13px;margin-left:8px;margin-bottom:8px;">عرض تفاصيل الطلب الكاملة</a>`
      : '',
    waDirectUrl
      ? `<a href="${escapeHtml(waDirectUrl)}" style="display:inline-block;background:#16a34a;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:13px;margin-left:8px;margin-bottom:8px;">مراسلة العميل واتساب</a>`
      : '',
    mapsUrl
      ? `<a href="${escapeHtml(mapsUrl)}" style="display:inline-block;background:#2563eb;color:#ffffff;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:13px;margin-left:8px;margin-bottom:8px;">موقع التوصيل (Maps)</a>`
      : '',
    `<a href="${escapeHtml(`${siteUrl}/ar/admin`)}" style="display:inline-block;background:#252a31;color:#fe9931;text-decoration:none;font-weight:700;padding:10px 18px;border-radius:10px;font-size:13px;margin-bottom:8px;">فتح لوحة التحكم</a>`
  ]
    .filter(Boolean)
    .join('');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:20px;background:#f5f5f5;font-family:Cairo,Tahoma,Arial,sans-serif;color:#252a31;">
  <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e5e7eb;box-shadow:0 4px 16px rgba(0,0,0,0.04);">
    <div style="background:#252a31;padding:18px 24px;display:flex;align-items:center;justify-content:space-between;">
      <div>
        <div style="font-size:18px;font-weight:800;color:#fe9931;">قمر للعطور | Qamar Fragrances</div>
        <div style="font-size:12px;color:#d1d5db;margin-top:2px;">نسخة بريدية تلقائية من تنبيهات الإدارة</div>
      </div>
      <span style="display:inline-block;background:${badgeBg};color:${badgeColor};border:1px solid rgba(254,153,49,0.5);padding:6px 12px;border-radius:999px;font-size:12px;font-weight:800;">${escapeHtml(badgeLabel)}</span>
    </div>
    <div style="padding:22px 24px;font-size:14px;color:#1f2937;background:#ffffff;">
      ${formattedHtmlLines}
      ${buttonsHtml ? `<div style="margin-top:18px;padding-top:14px;border-top:1px solid #f3f4f6;">${buttonsHtml}</div>` : ''}
    </div>
    <div style="background:#f9fafb;padding:12px 24px;font-size:11px;color:#6b7280;border-top:1px solid #e5e7eb;">
      تم إرسال هذا التنبيه تلقائياً عبر نظام إشعارات ${escapeHtml(storeName)} (${escapeHtml(siteUrl)}).
    </div>
  </div>
</body>
</html>`;

  return { subject, text: rawText, html };
}

export async function dispatchAdminNotificationEmail(
  sql: any,
  params: {
    type: WhatsAppNotificationType | string;
    text: string;
    order?: Partial<Order> | null;
    meta?: GatewayTransactionMeta | null;
    settings?: Partial<StoreSettings> | null;
    baseUrl?: string;
    force?: boolean;
    recipientOverride?: string;
    dispatchEmail?: (params: any) => Promise<any>;
    fetchFn?: typeof fetch;
  }
) {
  const cfg = resolveEmailConfig(params.settings);
  if (!params.force && !cfg.mirrorAdminWhatsApp) {
    return { success: false, skipped: true, reason: 'mirror_disabled' };
  }
  const recipients = params.recipientOverride
    ? params.recipientOverride
        .split(/[,;\n\r\s]+/)
        .map((e) => e.trim().toLowerCase())
        .filter((e) => e.includes('@'))
    : cfg.adminRecipients;

  if (!recipients.length) {
    return { success: false, skipped: true, reason: 'no_admin_email' };
  }

  const content = buildAdminAlertEmailContent({
    type: params.type,
    text: params.text,
    order: params.order,
    meta: params.meta,
    settings: params.settings,
    baseUrl: params.baseUrl
  });

  if (!cfg.configured && !params.dispatchEmail) {
    return { success: false, skipped: true, reason: 'email_provider_unconfigured' };
  }

  const sender = params.dispatchEmail || sendEmail;
  const result = await sender({
    to: recipients,
    subject: content.subject,
    text: content.text,
    html: content.html,
    replyTo: (params.order as any)?.customer_email || undefined,
    settings: params.settings,
    fetchFn: params.fetchFn
  });

  if (sql) {
    try {
      await ensureEmailNotificationsTable(sql);
      const id = `eml-${Date.now().toString(36)}-${randomBytes(3).toString('hex')}`;
      await sql`
        INSERT INTO email_notifications (id, order_id, order_number, recipient_email, from_email, provider, notification_type, subject, message_body, status, error_message)
        VALUES (
          ${id},
          ${(params.order as any)?.id || null},
          ${params.order?.order_number || null},
          ${recipients.join(', ')},
          ${result?.from || cfg.fromHeader || null},
          ${result?.provider || cfg.provider || 'none'},
          ${String(params.type || 'admin_alert')},
          ${content.subject},
          ${content.text},
          ${result?.success ? 'sent' : 'failed'},
          ${result?.error ? String(result.error) : null}
        );
      `;
    } catch {
      // Do not block checkout/payment flow if log insert fails
    }
  }

  return result;
}
