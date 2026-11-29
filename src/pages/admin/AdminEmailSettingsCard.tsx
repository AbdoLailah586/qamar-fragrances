import React, { useEffect, useState } from 'react';
import {
  Mail,
  CheckCircle2,
  AlertCircle,
  Send,
  RefreshCw,
  ShieldCheck,
  Globe
} from 'lucide-react';
import { neonDb } from '../../services/neonDb';

interface AdminEmailSettingsCardProps {
  storeEmail?: string;
}

export const AdminEmailSettingsCard: React.FC<AdminEmailSettingsCardProps> = ({ storeEmail }) => {
  const [adminAlertEmail, setAdminAlertEmail] = useState('qamaraboalnaga@gmail.com');
  const [mirrorAdminWhatsApp, setMirrorAdminWhatsApp] = useState(true);
  const [emailProvider, setEmailProvider] = useState<'auto' | 'resend' | 'smtp'>('auto');
  const [fromName, setFromName] = useState('Qamar Fragrances | قمر للعطور');
  const [fromAddress, setFromAddress] = useState('orders@qamar-fragrances.com');
  const [smtpHost, setSmtpHost] = useState('smtp.hostinger.com');
  const [smtpPort, setSmtpPort] = useState('465');
  const [smtpSecure, setSmtpSecure] = useState(true);
  const [smtpUser, setSmtpUser] = useState('');
  const [smtpPass, setSmtpPass] = useState('');
  const [resendApiKey, setResendApiKey] = useState('');

  const [hasSmtpPass, setHasSmtpPass] = useState(false);
  const [hasResendKey, setHasResendKey] = useState(false);
  const [activeProvider, setActiveProvider] = useState<string>('none');
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [usingCustomDomain, setUsingCustomDomain] = useState(false);
  const [configured, setConfigured] = useState(false);
  const [envSmtpConfigured, setEnvSmtpConfigured] = useState(false);
  const [envResendConfigured, setEnvResendConfigured] = useState(false);
  const [isGmailSmtp, setIsGmailSmtp] = useState(false);

  const [logs, setLogs] = useState<any[]>([]);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState(false);
  const [banner, setBanner] = useState<{ ok: boolean; text: string } | null>(null);

  const loadConfig = async () => {
    try {
      const [cfg, logRows] = await Promise.all([
        neonDb.getEmailAdminConfig(),
        neonDb.getEmailNotifications(25).catch(() => [])
      ]);
      if (Array.isArray(logRows)) setLogs(logRows);
      if (!cfg) return;
      setAdminAlertEmail(cfg.admin_alert_email || 'qamaraboalnaga@gmail.com');
      setMirrorAdminWhatsApp(cfg.email_mirror_admin_whatsapp !== false);
      setEmailProvider(cfg.email_provider || 'auto');
      setFromName(cfg.from_name || 'Qamar Fragrances | قمر للعطور');
      setFromAddress(cfg.requested_from_email || cfg.from_email || 'orders@qamar-fragrances.com');
      setSmtpHost(cfg.smtp_host || 'smtp.hostinger.com');
      setSmtpPort(String(cfg.smtp_port || 465));
      setSmtpSecure(cfg.smtp_secure !== false);
      setSmtpUser(cfg.smtp_user || '');
      setHasSmtpPass(Boolean(cfg.has_smtp_pass));
      setHasResendKey(Boolean(cfg.has_resend_key));
      setActiveProvider(cfg.provider || 'none');
      setEffectiveFrom(cfg.from_email || '');
      setUsingCustomDomain(Boolean(cfg.using_custom_domain));
      setConfigured(Boolean(cfg.configured));
      setEnvSmtpConfigured(Boolean(cfg.env_smtp_configured));
      setEnvResendConfigured(Boolean(cfg.env_resend_configured));
      setIsGmailSmtp(Boolean(cfg.is_gmail_smtp));
    } catch {}
  };

  useEffect(() => {
    void loadConfig();
  }, []);

  const handleSave = async () => {
    setBusy(true);
    setBanner(null);
    try {
      const res = await neonDb.saveEmailAdminConfig({
        admin_alert_email: adminAlertEmail.trim(),
        email_mirror_admin_whatsapp: mirrorAdminWhatsApp,
        email_provider: emailProvider,
        email_from_name: fromName.trim(),
        email_from_address: fromAddress.trim(),
        smtp_host: smtpHost.trim(),
        smtp_port: Number(smtpPort) || 465,
        smtp_secure: smtpSecure,
        smtp_user: smtpUser.trim(),
        smtp_pass: smtpPass.trim() || undefined,
        resend_api_key: resendApiKey.trim() || undefined
      });
      if (res?.success) {
        setSmtpPass('');
        setResendApiKey('');
        setBanner({ ok: true, text: 'تم حفظ إعدادات البريد والتنبيهات الإدارية بنجاح.' });
        await loadConfig();
      } else {
        setBanner({ ok: false, text: res?.error || 'تعذر حفظ إعدادات البريد.' });
      }
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'حدث خطأ أثناء الحفظ.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSendTest = async () => {
    setTesting(true);
    setBanner(null);
    try {
      const res = await neonDb.sendTestAdminEmail(
        adminAlertEmail.trim(),
        `✨ رسالة اختبارية من متجر قمر للعطور (${new Date().toLocaleString('ar-EG')})\nتؤكد أن نسخة تنبيهات الأدمن تصل بنجاح إلى بريد الإدارة.`
      );
      if (res?.success) {
        setBanner({
          ok: true,
          text: `تم إرسال الرسالة التجريبية بنجاح إلى ${adminAlertEmail.trim()} عبر ${res.from || effectiveFrom} (${String(res.provider || '').toUpperCase()}).`
        });
      } else {
        setBanner({ ok: false, text: res?.error || 'تعذر إرسال البريد التجريبي.' });
      }
      await loadConfig();
    } catch (e: any) {
      setBanner({ ok: false, text: e?.message || 'تعذر إرسال البريد التجريبي.' });
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2">
          <Mail className="w-5 h-5 text-[#fe9931]" />
          <span>تنبيهات البريد وإرسال الدومين الرسمي</span>
        </h1>
        <span
          className={`px-3 py-1 rounded-full text-xs font-bold flex items-center gap-1.5 ${
            configured ? 'bg-emerald-50 text-emerald-700 border border-emerald-200' : 'bg-amber-50 text-amber-800 border border-amber-200'
          }`}
        >
          {configured ? <CheckCircle2 className="w-3.5 h-3.5" /> : <AlertCircle className="w-3.5 h-3.5" />}
          <span>
            {configured
              ? usingCustomDomain
                ? `مفعّل من الدومين (${effectiveFrom})`
                : `مفعّل حالياً (${effectiveFrom || activeProvider.toUpperCase()})`
              : 'غير مضبوط بعد'}
          </span>
        </span>
      </div>

      {banner && (
        <div
          className={`p-3.5 rounded-xl text-sm font-medium border flex items-start gap-2 ${
            banner.ok ? 'bg-emerald-50 border-emerald-200 text-emerald-800' : 'bg-red-50 border-red-200 text-red-800'
          }`}
        >
          {banner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" /> : <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />}
          <span>{banner.text}</span>
        </div>
      )}

      {/* Admin WhatsApp-to-Email Mirror Card */}
      <div className="bg-white border rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="font-bold text-[#252a31] text-base">نسخة البريد التلقائية لتنبيهات الأدمن على واتساب</h2>
            <p className="text-xs text-gray-500 mt-1">
              كل رسالة تُرسل للإدارة على واتساب (طلب جديد، نجاح دفع أونلاين، أو فشل دفع وسببه) تُرسل تلقائياً كإيميل مرتب لنفس التفاصيل.
            </p>
          </div>
          <label className="inline-flex items-center gap-2 cursor-pointer select-none bg-[#fcfcfd] border px-3 py-2 rounded-xl">
            <input
              type="checkbox"
              checked={mirrorAdminWhatsApp}
              onChange={(e) => setMirrorAdminWhatsApp(e.target.checked)}
              className="w-4 h-4 accent-[#fe9931]"
            />
            <span className="text-xs font-bold text-[#252a31]">تفعيل الإرسال</span>
          </label>
        </div>

        <div className="grid md:grid-cols-2 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">بريد الأدمن المستلم (Gmail أو أكثر مفصولين بفاصلة)</label>
            <input
              type="text"
              dir="ltr"
              value={adminAlertEmail}
              onChange={(e) => setAdminAlertEmail(e.target.value)}
              placeholder="qamaraboalnaga@gmail.com"
              className="w-full px-3.5 py-2.5 border rounded-xl text-sm focus:ring-2 focus:ring-[#fe9931]/40 focus:border-[#fe9931] outline-none"
            />
          </div>
          <div className="bg-[#fcfcfd] border rounded-xl p-3 text-xs text-gray-600 space-y-1">
            <p>
              البريد الرسمي الظاهر للعملاء بالمتجر: <strong dir="ltr">{storeEmail || 'غير محدد'}</strong>
            </p>
            <p>
              حالة متغيرات الخادم (Vercel):{' '}
              <strong>
                {envResendConfigured ? 'RESEND_API_KEY مضبوط' : envSmtpConfigured ? 'SMTP مضبوط' : 'غير مضبوط في ENV'}
              </strong>
            </p>
          </div>
        </div>
      </div>

      {/* Domain Mailer Settings Card */}
      <div className="bg-white border rounded-2xl p-5 space-y-4 shadow-sm">
        <div className="flex items-start gap-2.5">
          <Globe className="w-5 h-5 text-[#fe9931] shrink-0 mt-0.5" />
          <div>
            <h2 className="font-bold text-[#252a31] text-base">الإرسال من الدومين المخصص (@qamar-fragrances.com)</h2>
            <p className="text-xs text-gray-500 mt-0.5">
              يدعم الإرسال عبر <strong>Resend</strong> (مجاني حتى 3,000 إيميل/شهر بسجلات DNS فقط بدون اشتراك إيميل شهري) أو عبر <strong>Hostinger SMTP</strong> (`smtp.hostinger.com`).
            </p>
          </div>
        </div>

        {isGmailSmtp && emailProvider !== 'resend' && (
          <div className="p-3 bg-amber-50 border border-amber-200 text-amber-900 rounded-xl text-xs">
            يعمل حالياً عبر <strong>Gmail SMTP ({smtpUser})</strong>. للإرسال بعنوان <strong dir="ltr">orders@qamar-fragrances.com</strong> مباشرةً، أضف مفتاح <strong>Resend API Key</strong> (مع توثيق DNS في هوستنجر) أو بيانات بريد هوستنجر <strong>smtp.hostinger.com</strong>.
          </div>
        )}

        <div className="grid md:grid-cols-3 gap-4">
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">طريقة الإرسال</label>
            <select
              value={emailProvider}
              onChange={(e) => setEmailProvider(e.target.value as any)}
              className="w-full px-3 py-2.5 border rounded-xl text-sm bg-white focus:border-[#fe9931] outline-none"
            >
              <option value="auto">تلقائي (يفضّل Resend عند توفره)</option>
              <option value="resend">Resend API (من الدومين)</option>
              <option value="smtp">SMTP (Hostinger / Gmail)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">اسم المُرسِل</label>
            <input
              type="text"
              value={fromName}
              onChange={(e) => setFromName(e.target.value)}
              placeholder="Qamar Fragrances | قمر للعطور"
              className="w-full px-3.5 py-2.5 border rounded-xl text-sm focus:border-[#fe9931] outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">إيميل المُرسِل على الدومين</label>
            <input
              type="email"
              dir="ltr"
              value={fromAddress}
              onChange={(e) => setFromAddress(e.target.value)}
              placeholder="orders@qamar-fragrances.com"
              className="w-full px-3.5 py-2.5 border rounded-xl text-sm focus:border-[#fe9931] outline-none"
            />
          </div>
        </div>

        {emailProvider !== 'smtp' && (
          <div>
            <label className="block text-xs font-bold text-gray-700 mb-1.5">
              Resend API Key {hasResendKey && <span className="text-emerald-600">(محفوظ — اتركه فارغاً للإبقاء عليه)</span>}
            </label>
            <input
              type="password"
              dir="ltr"
              value={resendApiKey}
              onChange={(e) => setResendApiKey(e.target.value)}
              placeholder={hasResendKey ? '••••••••••••••••••••••' : 're_xxxxxxxxxxxxxxxxx'}
              className="w-full px-3.5 py-2.5 border rounded-xl text-sm focus:border-[#fe9931] outline-none"
            />
          </div>
        )}

        {emailProvider !== 'resend' && (
          <div className="grid md:grid-cols-4 gap-3 pt-1">
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">SMTP Host</label>
              <input
                type="text"
                dir="ltr"
                value={smtpHost}
                onChange={(e) => setSmtpHost(e.target.value)}
                placeholder="smtp.hostinger.com"
                className="w-full px-3 py-2 border rounded-xl text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">SMTP Port</label>
              <input
                type="number"
                dir="ltr"
                value={smtpPort}
                onChange={(e) => setSmtpPort(e.target.value)}
                placeholder="465"
                className="w-full px-3 py-2 border rounded-xl text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">SMTP User / Email</label>
              <input
                type="text"
                dir="ltr"
                value={smtpUser}
                onChange={(e) => setSmtpUser(e.target.value)}
                placeholder="orders@qamar-fragrances.com"
                className="w-full px-3 py-2 border rounded-xl text-sm outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-gray-700 mb-1">
                SMTP Pass {hasSmtpPass && <span className="text-emerald-600">(محفوظ)</span>}
              </label>
              <input
                type="password"
                dir="ltr"
                value={smtpPass}
                onChange={(e) => setSmtpPass(e.target.value)}
                placeholder={hasSmtpPass ? '••••••••' : 'كلمة مرور البريد'}
                className="w-full px-3 py-2 border rounded-xl text-sm outline-none"
              />
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleSave}
            className="px-5 py-2.5 rounded-xl bg-[#252a31] text-[#fe9931] font-bold text-sm hover:opacity-95 disabled:opacity-60 flex items-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>{busy ? 'جاري الحفظ...' : 'حفظ إعدادات البريد'}</span>
          </button>

          <button
            type="button"
            disabled={testing || busy}
            onClick={handleSendTest}
            className="px-4 py-2.5 rounded-xl border border-[#fe9931] text-[#252a31] font-bold text-sm hover:bg-[#fe9931]/10 disabled:opacity-60 flex items-center gap-2 cursor-pointer"
          >
            <Send className="w-4 h-4 text-[#fe9931]" />
            <span>{testing ? 'جاري الإرسال...' : 'إرسال إيميل تجريبي إلى الأدمن'}</span>
          </button>
        </div>
      </div>

      {/* Email Notification Logs */}
      <div className="bg-white border rounded-2xl p-5 space-y-3 shadow-sm">
        <div className="flex items-center justify-between">
          <h2 className="font-bold text-[#252a31] text-sm">سجل إيميلات تنبيهات الإدارة</h2>
          <button
            type="button"
            onClick={() => void loadConfig()}
            className="text-xs font-bold text-gray-600 hover:text-[#252a31] flex items-center gap-1 cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>تحديث</span>
          </button>
        </div>

        {logs.length === 0 ? (
          <p className="text-xs text-gray-500 py-4 text-center">لم تُرسل إيميلات إدارية مسجلة بعد.</p>
        ) : (
          <div className="divide-y max-h-72 overflow-y-auto">
            {logs.map((row) => (
              <div key={row.id} className="py-2.5 text-xs flex flex-wrap items-center justify-between gap-2">
                <div className="space-y-0.5">
                  <div className="font-bold text-[#252a31]">{row.subject}</div>
                  <div className="text-gray-500" dir="ltr">
                    To: {row.recipient_email} {row.from_email ? `• From: ${row.from_email}` : ''} ({row.provider})
                  </div>
                  {row.error_message && <div className="text-red-600">{row.error_message}</div>}
                </div>
                <span
                  className={`px-2 py-0.5 rounded-full font-bold ${
                    row.status === 'sent' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'
                  }`}
                >
                  {row.status === 'sent' ? 'تم الإرسال' : 'فشل'}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
