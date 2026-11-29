export const DEFAULT_ADMIN_ALERT_EMAIL = 'qamaraboalnaga@gmail.com';
export const DEFAULT_DOMAIN_FROM_EMAIL = 'orders@qamar-fragrances.com';

const PROTECTED_EMAIL_SECRET_KEYS = ['smtp_pass', 'resend_api_key'];

export function parseEmailList(raw) {
  if (!raw) return [];
  const items = Array.isArray(raw) ? raw : String(raw).split(/[,;\n\r\s]+/);
  const seen = new Set();
  const result = [];
  for (const item of items) {
    const clean = String(item || '').trim().toLowerCase();
    if (!clean || !clean.includes('@') || !clean.split('@')[1]?.includes('.')) continue;
    if (!seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
    }
  }
  return result;
}

export function extractEmailAddress(raw) {
  const s = String(raw || '').trim();
  if (!s) return '';
  const bracketMatch = s.match(/<([^>]+)>/);
  const candidate = (bracketMatch ? bracketMatch[1] : s).trim().toLowerCase();
  if (!candidate.includes('@') || !candidate.split('@')[1]?.includes('.')) return '';
  return candidate;
}

export function formatFromHeader(name, email) {
  const cleanEmail = extractEmailAddress(email);
  if (!cleanEmail) return '';
  const cleanName = String(name || '')
    .replace(/[\r\n<>"]/g, '')
    .trim();
  return cleanName ? `"${cleanName}" <${cleanEmail}>` : cleanEmail;
}

export function stripEmailSecrets(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };
  for (const key of PROTECTED_EMAIL_SECRET_KEYS) {
    delete copy[key];
  }
  return copy;
}

export function resolveEmailConfig(settings = {}, env = process.env) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const preferenceRaw = String(s.email_provider || env.EMAIL_PROVIDER || 'auto')
    .trim()
    .toLowerCase();
  const preference = ['auto', 'resend', 'smtp'].includes(preferenceRaw) ? preferenceRaw : 'auto';

  const resendApiKey = String(s.resend_api_key || env.RESEND_API_KEY || '').trim();
  const smtpUser = String(s.smtp_user || env.SMTP_USER || '').trim();
  const smtpPass = String(s.smtp_pass || env.SMTP_PASS || '').replace(/\s+/g, '');
  const smtpHost = String(
    s.smtp_host ||
      env.SMTP_HOST ||
      (smtpUser.toLowerCase().endsWith('@gmail.com') ? 'smtp.gmail.com' : 'smtp.hostinger.com')
  ).trim();
  const parsedPort = parseInt(String(s.smtp_port || env.SMTP_PORT || '465'), 10);
  const smtpPort = Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : 465;
  const smtpSecure =
    s.smtp_secure !== undefined
      ? Boolean(s.smtp_secure)
      : env.SMTP_SECURE !== undefined
        ? String(env.SMTP_SECURE).toLowerCase() !== 'false'
        : smtpPort === 465;

  const hasResend = Boolean(resendApiKey);
  const hasSmtp = Boolean(smtpUser && smtpPass);

  let provider = 'none';
  if (preference === 'resend' && hasResend) {
    provider = 'resend';
  } else if (preference === 'smtp' && hasSmtp) {
    provider = 'smtp';
  } else if (preference === 'auto') {
    if (hasResend) provider = 'resend';
    else if (hasSmtp) provider = 'smtp';
  }

  const fromName = String(
    s.email_from_name || env.EMAIL_FROM_NAME || s.store_name || 'Qamar Fragrances | قمر للعطور'
  ).trim();
  const configuredFromRaw = String(s.email_from_address || env.EMAIL_FROM || env.SMTP_FROM || '').trim();
  const requestedFromEmail = extractEmailAddress(configuredFromRaw);

  const isGmailSmtp =
    provider === 'smtp' &&
    (smtpHost.toLowerCase().includes('gmail.com') || smtpUser.toLowerCase().endsWith('@gmail.com'));

  let fromEmail = '';
  if (provider === 'resend') {
    fromEmail = requestedFromEmail || DEFAULT_DOMAIN_FROM_EMAIL;
  } else if (provider === 'smtp') {
    const smtpUserEmail = extractEmailAddress(smtpUser);
    if (isGmailSmtp) {
      fromEmail = smtpUserEmail || requestedFromEmail;
    } else {
      fromEmail = requestedFromEmail || smtpUserEmail || DEFAULT_DOMAIN_FROM_EMAIL;
    }
  } else {
    fromEmail = requestedFromEmail || DEFAULT_DOMAIN_FROM_EMAIL;
  }

  const fromHeader = formatFromHeader(fromName, fromEmail) || configuredFromRaw || DEFAULT_DOMAIN_FROM_EMAIL;
  const fromDomain = fromEmail.split('@')[1] || '';
  const usingCustomDomain = Boolean(
    fromDomain && fromDomain !== 'gmail.com' && fromDomain !== 'googlemail.com' && !fromDomain.endsWith('.vercel.app')
  );

  const rawAdminEmails =
    s.admin_alert_email !== undefined && s.admin_alert_email !== null
      ? s.admin_alert_email
      : env.ADMIN_ALERT_EMAIL || DEFAULT_ADMIN_ALERT_EMAIL;
  const adminRecipients = parseEmailList(rawAdminEmails);
  const mirrorAdminWhatsApp = s.email_mirror_admin_whatsapp !== false;

  return {
    configured: provider !== 'none',
    provider,
    preference,
    hasResend,
    hasSmtp,
    resendApiKey,
    smtpHost,
    smtpPort,
    smtpSecure,
    smtpUser,
    smtpPass,
    fromName,
    fromEmail,
    fromHeader,
    requestedFromEmail,
    isGmailSmtp,
    usingCustomDomain,
    adminRecipients,
    adminAlertEmailRaw: Array.isArray(rawAdminEmails) ? rawAdminEmails.join(', ') : String(rawAdminEmails || ''),
    mirrorAdminWhatsApp,
    envResendConfigured: Boolean(env.RESEND_API_KEY?.trim()),
    envSmtpConfigured: Boolean(env.SMTP_USER?.trim() && env.SMTP_PASS?.trim())
  };
}

export function toAdminEmailState(settings = {}, env = process.env) {
  const cfg = resolveEmailConfig(settings, env);
  return {
    configured: cfg.configured,
    provider: cfg.provider,
    email_provider: cfg.preference,
    from_name: cfg.fromName,
    from_email: cfg.fromEmail,
    requested_from_email: cfg.requestedFromEmail || '',
    using_custom_domain: cfg.usingCustomDomain,
    is_gmail_smtp: cfg.isGmailSmtp,
    smtp_host: cfg.smtpHost,
    smtp_port: cfg.smtpPort,
    smtp_secure: cfg.smtpSecure,
    smtp_user: cfg.smtpUser,
    has_smtp_pass: Boolean(cfg.smtpPass),
    has_resend_key: cfg.hasResend,
    env_smtp_configured: cfg.envSmtpConfigured,
    env_resend_configured: cfg.envResendConfigured,
    admin_alert_email: cfg.adminAlertEmailRaw || DEFAULT_ADMIN_ALERT_EMAIL,
    admin_recipients: cfg.adminRecipients,
    email_mirror_admin_whatsapp: cfg.mirrorAdminWhatsApp
  };
}

export async function sendEmail(params) {
  const {
    to,
    subject,
    text,
    html,
    replyTo,
    settings,
    env = process.env,
    fetchFn = typeof fetch === 'function' ? fetch : undefined,
    createTransportFn
  } = params || {};

  const recipients = parseEmailList(to);
  if (recipients.length === 0) {
    return { success: false, skipped: true, provider: 'none', error: 'لا يوجد بريد مستلم صالح.' };
  }

  const cfg = resolveEmailConfig(settings, env);
  if (!cfg.configured) {
    return {
      success: false,
      skipped: true,
      provider: 'none',
      error: 'خدمة إرسال البريد غير مضبوطة (أدخل Resend API Key أو بيانات SMTP).'
    };
  }

  if (cfg.provider === 'resend') {
    if (!fetchFn) {
      return { success: false, provider: 'resend', error: 'fetch غير متاح لإرسال البريد عبر Resend.' };
    }
    try {
      const payload = {
        from: cfg.fromHeader,
        to: recipients,
        subject: String(subject || 'إشعار من قمر للعطور'),
        ...(text ? { text: String(text) } : {}),
        ...(html ? { html: String(html) } : {}),
        ...(replyTo ? { reply_to: replyTo } : {})
      };
      const res = await fetchFn('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(payload)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        return {
          success: false,
          provider: 'resend',
          from: cfg.fromHeader,
          to: recipients,
          error: data?.message || data?.name || `Resend HTTP ${res.status}`
        };
      }
      return {
        success: true,
        provider: 'resend',
        from: cfg.fromHeader,
        to: recipients,
        messageId: data?.id || ''
      };
    } catch (err) {
      return {
        success: false,
        provider: 'resend',
        from: cfg.fromHeader,
        to: recipients,
        error: err?.message || 'تعذر الاتصال بخدمة Resend.'
      };
    }
  }

  try {
    let createTransport = createTransportFn;
    if (!createTransport) {
      const mod = await import('nodemailer');
      createTransport = mod.default?.createTransport || mod.createTransport;
    }
    const transporter = createTransport({
      service: cfg.smtpUser.toLowerCase().endsWith('@gmail.com') && cfg.smtpHost.includes('gmail.com') ? 'gmail' : undefined,
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      auth: {
        user: cfg.smtpUser,
        pass: cfg.smtpPass
      }
    });
    const info = await transporter.sendMail({
      from: cfg.fromHeader,
      to: recipients.join(', '),
      subject: String(subject || 'إشعار من قمر للعطور'),
      ...(text ? { text: String(text) } : {}),
      ...(html ? { html: String(html) } : {}),
      ...(replyTo ? { replyTo } : {})
    });
    return {
      success: true,
      provider: 'smtp',
      from: cfg.fromHeader,
      to: recipients,
      messageId: info?.messageId || ''
    };
  } catch (err) {
    return {
      success: false,
      provider: 'smtp',
      from: cfg.fromHeader,
      to: recipients,
      error: err?.message || 'تعذر إرسال البريد عبر SMTP.'
    };
  }
}
