import { decryptSecret } from './security.js';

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

function isGmailHost(host) {
  const h = String(host || '').trim().toLowerCase();
  return h === 'gmail.com' || h.endsWith('.gmail.com');
}

function escapeOtpHtml(raw) {
  return String(raw ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function maskEmailAddress(email) {
  const clean = String(email || '').trim();
  const [local, domain] = clean.split('@');
  if (!local || !domain) return clean;
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}***@${domain}`;
}

export function buildEnterpriseOtpEmail(params = {}) {
  const rawCode = String(params.code || '').replace(/\s+/g, '').trim();
  const spacedCode = rawCode.length === 6 ? `${rawCode.slice(0, 3)} ${rawCode.slice(3)}` : rawCode;
  const purpose = String(params.purpose || 'verification');
  const recipientEmail = String(params.recipientEmail || '').trim();
  const recipientName = String(params.recipientName || '').trim();
  const supportUrl = String(params.supportUrl || 'https://qamar-fragrances.com/ar/contact-us').trim();
  const siteHost = (() => {
    try {
      return new URL(supportUrl).host || 'qamar-fragrances.com';
    } catch {
      return 'qamar-fragrances.com';
    }
  })();

  const isAdminLogin = purpose === 'admin_login';
  const isLogin = purpose === 'login';
  const headingAr = isAdminLogin
    ? 'رمز تأكيد دخول الإدارة'
    : isLogin
      ? 'رمز تسجيل الدخول'
      : 'رمز التحقق من الحساب';
  const headingEn = isAdminLogin
    ? 'Admin Verification Code'
    : isLogin
      ? 'Sign-in Verification Code'
      : 'Verification Code';
  const subject = isAdminLogin
    ? `رمز تأكيد دخول إدارة قمر للعطور: ${spacedCode}`
    : isLogin
      ? `رمز دخولك في قمر للعطور: ${spacedCode}`
      : `رمز التحقق الخاص بك في قمر للعطور: ${spacedCode}`;

  const textLines = [
    recipientName ? `مرحباً ${recipientName}،` : 'مرحباً بك،',
    isAdminLogin
      ? `رمز تأكيد دخول لوحة إدارة قمر للعطور هو: ${spacedCode}`
      : `رمز التحقق الخاص بك في قمر للعطور هو: ${spacedCode}`,
    'هذا الرمز صالح لمدة 10 دقائق ويُستخدم لمرة واحدة فقط. لا تشاركه مع أي شخص.',
    '',
    `لا تتعرف على هذا الطلب؟ تواصل معنا فوراً: ${supportUrl}`
  ];

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:32px 14px;background-color:#f4f5f7;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Cairo,Tahoma,Arial,sans-serif;color:#181b20;">
  <div style="max-width:520px;margin:0 auto;">
    <div style="text-align:center;padding-bottom:20px;">
      <span style="display:inline-flex;align-items:center;gap:8px;vertical-align:middle;">
        <span style="display:inline-block;width:28px;height:28px;line-height:28px;border-radius:999px;background:#252a31;color:#fe9931;font-size:14px;font-weight:900;text-align:center;">ق</span>
        <span style="font-size:19px;font-weight:800;letter-spacing:-0.3px;color:#181b20;vertical-align:middle;">qamar <span style="color:#fe9931;font-weight:700;">| قمر للعطور</span></span>
      </span>
    </div>

    <div style="background:#ffffff;border:1px solid #e6e8ec;border-radius:16px;padding:34px 26px;text-align:center;box-shadow:0 1px 3px rgba(16,24,40,0.04);">
      <h1 style="margin:0 0 8px 0;font-size:21px;font-weight:800;color:#181b20;">${escapeOtpHtml(headingAr)}</h1>
      <div style="font-size:12px;font-weight:600;color:#8b919c;letter-spacing:0.3px;margin-bottom:14px;" dir="ltr">${escapeOtpHtml(headingEn)}</div>
      <p style="margin:0 auto 24px auto;max-width:360px;font-size:14px;line-height:1.65;color:#525866;">
        هذا الرمز صالح لمدة <strong>10 دقائق</strong> ويُستخدم لمرة واحدة فقط.<br>لا تشارك هذا الرمز مع أي شخص.
      </p>
      <div dir="ltr" style="display:inline-block;padding:14px 28px;border-radius:12px;background:#f8f9fb;border:1px solid #e6e8ec;font-family:'SFMono-Regular',Consolas,'Liberation Mono',Menlo,monospace;font-size:34px;font-weight:800;letter-spacing:5px;color:#181b20;">
        ${escapeOtpHtml(spacedCode)}
      </div>
      ${recipientEmail ? `<div style="margin-top:18px;font-size:12px;color:#8b919c;" dir="ltr">Sent to ${escapeOtpHtml(recipientEmail)}</div>` : ''}
    </div>

    <div style="height:12px;"></div>

    <div style="background:#ffffff;border:1px solid #e6e8ec;border-radius:16px;padding:18px 24px;text-align:right;">
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
        <tr>
          <td width="30" valign="top" style="padding-top:2px;">
            <span style="display:inline-block;width:22px;height:22px;line-height:22px;border-radius:999px;border:1.5px solid #9ca3af;color:#4b5563;font-size:12px;font-weight:700;text-align:center;">؟</span>
          </td>
          <td valign="top">
            <div style="font-size:13px;font-weight:700;color:#181b20;margin-bottom:4px;">ألا تتعرف على هذا الطلب؟</div>
            <div style="font-size:12.5px;line-height:1.6;color:#6b7280;">
              إذا كنت تعتقد أنك تلقيت هذا البريد بالخطأ ولم تطلب هذا الكود، يرجى تجاهل الرسالة أو
              <a href="${escapeOtpHtml(supportUrl)}" style="color:#252a31;font-weight:700;text-decoration:underline;">التواصل مع الدعم الفني</a>.
            </div>
          </td>
        </tr>
      </table>
    </div>

    <div style="text-align:center;margin-top:18px;font-size:11px;color:#8b919c;line-height:1.6;" dir="ltr">
      Qamar Fragrances · Mansoura, Egypt · ${escapeOtpHtml(siteHost)}
    </div>
  </div>
</body>
</html>`;

  return { subject, text: textLines.join('\n'), html, formattedCode: spacedCode };
}

export function stripEmailSecrets(settings) {
  if (!settings || typeof settings !== 'object') return settings;
  const copy = { ...settings };
  for (const key of PROTECTED_EMAIL_SECRET_KEYS) {
    delete copy[key];
  }
  return copy;
}

export function buildPasswordResetEmail({ resetUrl = '', recipientName = '', recipientEmail = '', expiresMinutes = 15 } = {}) {
  const cleanUrl = String(resetUrl || '').trim();
  const subject = 'إعادة تعيين كلمة المرور — قمر للعطور';
  const text = [
    recipientName ? `مرحباً ${recipientName}،` : 'مرحباً بك،',
    'تلقينا طلباً لإعادة تعيين كلمة المرور الخاصة بحسابك في متجر قمر للعطور.',
    `افتح الرابط التالي خلال ${expiresMinutes} دقيقة لإدخال كلمة المرور الجديدة (يُستخدم لمرة واحدة فقط):`,
    cleanUrl,
    '',
    'إذا لم تطلب تغيير كلمة المرور، تجاهل هذه الرسالة ولن يتأثر حسابك.'
  ].join('\n');

  const html = `<!doctype html>
<html lang="ar" dir="rtl">
<body style="margin:0;padding:32px 14px;background:#f4f5f7;font-family:Cairo,Tahoma,Arial,sans-serif;color:#181b20;">
  <div style="max-width:520px;margin:0 auto;background:#fff;border:1px solid #e6e8ec;border-radius:16px;padding:32px 24px;text-align:center;">
    <div style="font-size:19px;font-weight:800;margin-bottom:12px;">قمر للعطور | Qamar Fragrances</div>
    <h1 style="font-size:20px;margin:0 0 10px;">إعادة تعيين كلمة المرور</h1>
    <p style="font-size:14px;line-height:1.7;color:#525866;margin:0 0 22px;">
      هذا الرابط صالح لمدة <strong>${expiresMinutes} دقيقة</strong> ويُستخدم لمرة واحدة فقط، وبعد تغييره يتم تسجيل الخروج من جميع الأجهزة لحمايتك.
    </p>
    <a href="${escapeOtpHtml(cleanUrl)}" style="display:inline-block;background:#fe9931;color:#fff;text-decoration:none;font-weight:800;padding:12px 28px;border-radius:999px;font-size:14px;">
      تعيين كلمة مرور جديدة
    </a>
    ${recipientEmail ? `<p style="margin-top:20px;font-size:12px;color:#8b919c;" dir="ltr">${escapeOtpHtml(recipientEmail)}</p>` : ''}
  </div>
</body>
</html>`;
  return { subject, text, html };
}

export function resolveEmailConfig(settings = {}, env = process.env) {
  const s = settings && typeof settings === 'object' ? settings : {};
  const preferenceRaw = String(s.email_provider || env.EMAIL_PROVIDER || 'auto')
    .trim()
    .toLowerCase();
  const preference = ['auto', 'resend', 'smtp'].includes(preferenceRaw) ? preferenceRaw : 'auto';

  const resendApiKey = decryptSecret(String(s.resend_api_key || env.RESEND_API_KEY || '').trim()).trim();
  const smtpUser = String(s.smtp_user || env.SMTP_USER || '').trim();
  const smtpPass = decryptSecret(String(s.smtp_pass || env.SMTP_PASS || '').trim()).replace(/\s+/g, '');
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
    (isGmailHost(smtpHost) || smtpUser.toLowerCase().endsWith('@gmail.com'));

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
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(8000)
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
      service: cfg.smtpUser.toLowerCase().endsWith('@gmail.com') && isGmailHost(cfg.smtpHost) ? 'gmail' : undefined,
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      secure: cfg.smtpSecure,
      connectionTimeout: 8000,
      greetingTimeout: 8000,
      socketTimeout: 10000,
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
