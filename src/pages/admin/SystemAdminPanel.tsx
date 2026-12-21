import React, { useState, useEffect } from 'react';
import {
  Shield, Settings, MessageCircle, Mail, KeyRound,
  Send, CheckCircle2, AlertCircle, RefreshCw, ExternalLink, PlugZap
} from 'lucide-react';
import { useStore } from '../../context/StoreContext';
import { useAuth } from '../../context/AuthContext';
import { neonDb } from '../../services/neonDb';
import { whatsappUrl } from '../../utils/whatsappService';
import { UsersCrmPanel } from './UsersCrmPanel';
import { MarketingAdToolsCard } from './MarketingAdToolsCard';
import { PaymentGatewaySettingsCard } from './PaymentGatewaySettingsCard';
import { AdminEmailSettingsCard } from './AdminEmailSettingsCard';
import { PolicyPagesEditorCard } from './PolicyPagesEditorCard';
import { GovernorateShippingRatesCard, type ShippingConfigPatch } from './GovernorateShippingRatesCard';
import type { PolicyPagesConfig, WhatsAppAutoTriggers, WhatsAppNotificationLog, WhatsAppTemplates } from '../../types';

const AUTO_TRIGGER_OPTIONS: Array<{
  key: keyof WhatsAppAutoTriggers;
  title: string;
  desc: string;
}> = [
  {
    key: 'admin_new_order',
    title: 'تنبيه فوري للأدمن على الواتساب عند وصول أي طلب جديد',
    desc: 'يرسل رسالة فورية لأرقام الإدارة فور تسجيل طلب جديد.'
  },
  {
    key: 'admin_payment_success',
    title: 'تنبيه الأدمن فور نجاح أي معاملة دفع إلكتروني',
    desc: 'يرسل لأرقام الإدارة فور تحصيل أي عملية ناجحة عبر Kashier / Paymob مع المبلغ ومرجع العملية.'
  },
  {
    key: 'admin_payment_failed',
    title: 'تنبيه الأدمن فور فشل أي معاملة دفع + سبب الفشل',
    desc: 'يرسل لأرقام الإدارة فور رفض أو فشل أي محاولة دفع عبر البوابة مع كود الرد وسبب الفشل التفصيلي.'
  },
  {
    key: 'payment_failed_customer',
    title: 'إبلاغ العميل على الواتساب عند فشل الدفع + رابط إعادة المحاولة',
    desc: 'يرسل للعميل فور فشل الدفع الإلكتروني ليخبره أن الطلب مسجل ويوفر له رابطاً لإعادة محاولة الدفع فوراً.'
  },
  {
    key: 'order_confirmed',
    title: 'تأكيد الأوردر للعميل (Confirm Order)',
    desc: 'يرسل للعميل رسالة تأكيد استلام/اعتماد الطلب.'
  },
  {
    key: 'payment_verified',
    title: 'تأكيد الدفع للعميل (Payment Confirmed)',
    desc: 'يرسل للعميل رسالة تأكيد الدفع عند مراجعته أو سداده.'
  },
  {
    key: 'processing',
    title: 'تسليم الطلب لشركة الشحن (Processing)',
    desc: 'يرسل للعميل عند تجهيز المحل للطلب وتحويله لشركة الشحن.'
  },
  {
    key: 'shipped',
    title: 'تم شحن الطلب مع الشركة (Shipped)',
    desc: 'يرسل للعميل عند تأكيد شحن الأوردر مع شركة الشحن.'
  },
  {
    key: 'out_for_delivery',
    title: 'خرج للتوصيل اليوم (Out for Delivery)',
    desc: 'يرسل للعميل عند خروج الشحنة مع المندوب اليوم.'
  },
  {
    key: 'delivered',
    title: 'تم التوصيل بنجاح (Delivered)',
    desc: 'يرسل للعميل رسالة التهنئة بعد تسليم الطلب.'
  },
  {
    key: 'cancelled',
    title: 'إلغاء الطلب (Cancelled)',
    desc: 'يرسل للعميل إشعاراً عند إلغاء الطلب.'
  }
];

const DEFAULT_TRIGGERS_STATE: WhatsAppAutoTriggers = {
  admin_new_order: false,
  admin_payment_success: false,
  admin_payment_failed: false,
  payment_failed_customer: false,
  order_confirmed: false,
  payment_verified: false,
  processing: false,
  shipped: false,
  out_for_delivery: false,
  delivered: false,
  cancelled: false,
};

const TEMPLATE_LABELS: { key: keyof WhatsAppTemplates; title: string; desc: string }[] = [
  { key: 'admin_new_order', title: '١. تنبيه الأدمن الفوري عند طلب جديد (يُرسل للإدارة)', desc: 'يُرسل لرقم/أرقام الأدمن بكل بيانات العميل والطلب وطريقة الدفع ورابط الشات المباشر لتأكيد الطلب مع العميل.' },
  { key: 'admin_payment_success', title: '٢. تنبيه الأدمن عند نجاح معاملة دفع إلكتروني (يُرسل للإدارة)', desc: 'يُرسل تلقائياً للإدارة عند نجاح الدفع أونلاين مع مرجع العملية والمبلغ والوسيلة.' },
  { key: 'admin_payment_failed', title: '٣. تنبيه الأدمن عند فشل معاملة دفع + سبب الفشل (يُرسل للإدارة)', desc: 'يُرسل تلقائياً للإدارة عند رفض أو فشل العملية مع كود الرد ({response_code}) وسبب الفشل ({failure_reason}).' },
  { key: 'payment_failed_customer', title: '٤. رسالة للعميل عند عدم اكتمال الدفع + رابط إعادة المحاولة (يُرسل للعميل)', desc: 'يرسل للعميل إشعاراً أن طلبه مسجل مع رابط الدفع المباشر ({retry_payment_url}).' },
  { key: 'order_confirmed', title: '٥. تأكيد استلام الطلب (يُرسل للعميل)', desc: 'رسالة تأكيد استلام أو اعتماد الطلب للعميل.' },
  { key: 'payment_verified', title: '٦. تأكيد الدفع الإلكتروني (يُرسل للعميل)', desc: 'رسالة تأكيد مراجعة أو سداد قيمة الطلب.' },
  { key: 'processing', title: '٧. تجهيز الطلب وتسليمه لشركة الشحن', desc: 'يُرسل عند تحويل الحالة إلى processing (تسليم لشركة الشحن).' },
  { key: 'shipped', title: '٨. تم شحن الطلب مع المندوب', desc: 'يُرسل عند التغليف أو تحويل الحالة إلى shipped.' },
  { key: 'out_for_delivery', title: '٩. الشحنة في طريقها للتسليم اليوم', desc: 'يُرسل عند تحويل الحالة إلى out_for_delivery.' },
  { key: 'delivered', title: '١٠. تم تسليم الطلب بنجاح', desc: 'رسالة تهنئة بعد التسليم.' },
  { key: 'cancelled', title: '١١. إلغاء الطلب', desc: 'إشعار مهذب عند إلغاء الطلب.' },
  { key: 'review_request', title: '١٢. طلب تقييم العطر ⭐', desc: 'إشعار سريع بعد التسليم لطلب رأي العميل.' }
];

export const SystemAdminPanel: React.FC<{ section: 'users' | 'security' | 'settings' | 'whatsapp' | 'emails' }> = ({ section }) => {
  const { settings, updateSettings, refreshSettings } = useStore();
  const { user } = useAuth();
  const [logs, setLogs] = useState<any[]>([]);
  const [totpSecret, setTotpSecret] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [formSettings, setFormSettings] = useState(settings);
  const [msg, setMsg] = useState('');
  const [errMsg, setErrMsg] = useState('');
  const [shieldReport, setShieldReport] = useState<{ activeBlocks: any[]; recentHighTraffic: any[] }>({
    activeBlocks: [],
    recentHighTraffic: []
  });
  const [sysErrors, setSysErrors] = useState<{ items: any[]; stats: { open_total: number; open_critical: number } }>({
    items: [],
    stats: { open_total: 0, open_critical: 0 }
  });
  const [jobsSummary, setJobsSummary] = useState<{ items: any[]; counts: { pending: number; processing: number; completed: number; failed: number } }>({
    items: [],
    counts: { pending: 0, processing: 0, completed: 0, failed: 0 }
  });
  const [breachReports, setBreachReports] = useState<any[]>([]);
  const [rumRows, setRumRows] = useState<any[]>([]);
  const [opsMsg, setOpsMsg] = useState('');

  // WhatsApp Pro CRM State
  const [waUrl, setWaUrl] = useState('');
  const [waEmail, setWaEmail] = useState('');
  const [waPass, setWaPass] = useState('');
  const [hasSavedPass, setHasSavedPass] = useState(false);
  const [envConfigured, setEnvConfigured] = useState(false);
  const [triggers, setTriggers] = useState<WhatsAppAutoTriggers>(DEFAULT_TRIGGERS_STATE);
  const [adminAlertNumber, setAdminAlertNumber] = useState('201003732029');
  const [templates, setTemplates] = useState<WhatsAppTemplates>({});
  const [waLogs, setWaLogs] = useState<WhatsAppNotificationLog[]>([]);
  const [waStatusBanner, setWaStatusBanner] = useState<{ ok: boolean; text: string } | null>(null);
  const [testPhone, setTestPhone] = useState('01554826209');
  const [testText, setTestText] = useState('✨ رسالة تجربة من لوحة تحكم قمر للعطور (Qamar Fragrances)');
  const [busyWa, setBusyWa] = useState(false);

  const loadWhatsAppData = async () => {
    try {
      const [cfg, notifRows] = await Promise.all([
        neonDb.getWhatsAppAdminConfig(),
        neonDb.getWhatsAppNotifications(60)
      ]);
      if (cfg) {
        setWaUrl(cfg.whatsapp_automation_url || '');
        setWaEmail(cfg.whatsapp_automation_email || '');
        setHasSavedPass(Boolean(cfg.has_saved_password));
        setEnvConfigured(Boolean(cfg.env_configured));
        if (cfg.whatsapp_auto_triggers && typeof cfg.whatsapp_auto_triggers === 'object') {
          setTriggers({ ...DEFAULT_TRIGGERS_STATE, ...cfg.whatsapp_auto_triggers });
        } else {
          setTriggers({
            admin_new_order: cfg.auto_alert_admin_on_order === true,
            admin_payment_success: false,
            admin_payment_failed: false,
            payment_failed_customer: false,
            order_confirmed: cfg.auto_send_on_order === true,
            payment_verified: cfg.auto_send_on_status_change === true,
            processing: cfg.auto_send_on_status_change === true,
            shipped: cfg.auto_send_on_status_change === true,
            out_for_delivery: cfg.auto_send_on_status_change === true,
            delivered: cfg.auto_send_on_status_change === true,
            cancelled: cfg.auto_send_on_status_change === true,
          });
        }
        setAdminAlertNumber(cfg.admin_alert_whatsapp_number || cfg.whatsapp_number || '201003732029');
        setTemplates(cfg.whatsapp_templates || {});
      }
      setWaLogs(Array.isArray(notifRows) ? notifRows : []);
    } catch {}
  };

  const setAllTriggers = (enabled: boolean) => {
    setTriggers({
      admin_new_order: enabled,
      admin_payment_success: enabled,
      admin_payment_failed: enabled,
      payment_failed_customer: enabled,
      order_confirmed: enabled,
      payment_verified: enabled,
      processing: enabled,
      shipped: enabled,
      out_for_delivery: enabled,
      delivered: enabled,
      cancelled: enabled,
    });
  };

  useEffect(() => {
    if (section === 'security') {
      neonDb.getAuditLog(100).then(setLogs).catch(() => {});
      neonDb.getSecurityShieldReport().then(r => { if (r) setShieldReport(r); }).catch(() => {});
      neonDb.getSystemErrors({ limit: 50 }).then(r => { if (r?.items) setSysErrors(r); }).catch(() => {});
      neonDb.getBackgroundJobsSummary(30).then(r => { if (r?.items) setJobsSummary(r); }).catch(() => {});
      neonDb.listBreachReports(50).then(r => { if (Array.isArray(r)) setBreachReports(r); }).catch(() => {});
      neonDb.getRumSummary(7).then(r => { if (Array.isArray(r)) setRumRows(r); }).catch(() => {});
    }
    if (section === 'settings') void refreshSettings();
    if (section === 'whatsapp') void loadWhatsAppData();
  }, [section]);

  useEffect(() => {
    if (section === 'settings') setFormSettings(settings);
  }, [section, settings]);

  if (section === 'users') {
    return <UsersCrmPanel />;
  }

  if (section === 'security') {
    return (
      <div className="space-y-6">
        <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2"><Shield className="w-5 h-5 text-[#fe9931]" /><span>الأمان ومنع K6 والسكرابينج وRate Limiter</span></h1>

        {/* Live Shield & Rate Limiter Card */}
        <div className="bg-white border rounded-2xl p-5 space-y-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <p className="font-extrabold text-sm text-[#252a31]">درع الحماية ضد K6 والسكرابينج والهجمات الآلية</p>
              <p className="text-[11px] text-gray-500 mt-0.5">
                حماية متعددة الطبقات: Vercel Edge PoW + حظر أدوات k6/Scrapers + BotID + Neon Distributed Rate Limiter + حماية علامة مائية على الصور.
              </p>
            </div>
            <button
              type="button"
              onClick={() => neonDb.getSecurityShieldReport().then(r => r && setShieldReport(r)).catch(() => {})}
              className="px-3 py-1.5 rounded-full bg-gray-100 hover:bg-gray-200 font-bold text-[#252a31] flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>تحديث السجل</span>
            </button>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 text-[11px]">
            <div className="p-3 rounded-xl bg-green-50 border border-green-200">
              <p className="font-extrabold text-green-800">Edge Shield & PoW</p>
              <p className="text-green-700 mt-0.5">حظر k6 / curl / Scrapers قبل السيرفر</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="font-extrabold text-[#252a31]">Sign-In & OTP Limit</p>
              <p className="text-gray-600 mt-0.5">دخول: 10/15د · OTP: 6/15د لكل IP</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="font-extrabold text-[#252a31]">API & Order Limits</p>
              <p className="text-gray-600 mt-0.5">GET: 75/د · POST: 80/د · تتبع: 15/10د</p>
            </div>
            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200">
              <p className="font-extrabold text-[#252a31]">محظورات نشطة الآن</p>
              <p className="text-lg font-black text-red-600 mt-0.5">{shieldReport.activeBlocks?.length || 0}</p>
            </div>
          </div>

          {shieldReport.recentHighTraffic?.length > 0 && (
            <div className="overflow-x-auto border rounded-xl">
              <table className="w-full text-xs text-right">
                <thead className="bg-gray-50 font-bold text-gray-500">
                  <tr><th className="p-2.5">النطاق / المفتاح</th><th className="p-2.5">IP</th><th className="p-2.5">الطلبات</th><th className="p-2.5">الحالة</th></tr>
                </thead>
                <tbody className="divide-y">
                  {shieldReport.recentHighTraffic.slice(0, 15).map((r: any) => (
                    <tr key={r.bucket_key}>
                      <td className="p-2.5 font-mono text-[11px]" dir="ltr">{r.bucket_key}</td>
                      <td className="p-2.5 font-mono text-[11px]" dir="ltr">{r.last_ip || '-'}</td>
                      <td className="p-2.5 font-bold">{r.hits}</td>
                      <td className="p-2.5">
                        <span className={`px-2 py-0.5 rounded-full font-bold text-[10px] ${r.is_blocked ? 'bg-red-100 text-red-700' : 'bg-gray-100 text-gray-700'}`}>
                          {r.is_blocked ? 'محظور مؤقتاً (429)' : 'مراقَب'}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="bg-white border rounded-2xl p-5 space-y-3 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="font-bold text-sm flex items-center gap-2"><KeyRound className="w-4 h-4 text-[#fe9931]" /> المصادقة الثنائية TOTP 2FA لحسابك</p>
            <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold ${user?.totp_enabled ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-600'}`}>
              {user?.totp_enabled ? 'مفعّلة' : 'غير مفعّلة'}
            </span>
          </div>
          {user?.totp_enabled ? (
            <div className="space-y-2">
              <p className="text-gray-600">المصادقة الثنائية عبر تطبيق Authenticator مفعّلة حالياً على حسابك. لتعطيلها أدخل كود الـ 6 أرقام من التطبيق:</p>
              <div className="flex flex-wrap gap-2">
                <input type="text" value={totpCode} onChange={e => setTotpCode(e.target.value.replace(/\D/g, '').slice(0, 6))} placeholder="كود التطبيق 6 أرقام" className="px-3 py-1.5 border rounded-xl" dir="ltr" />
                <button type="button" onClick={async () => {
                  if (!user) return;
                  const r = await neonDb.disableTotp(user.id, totpCode);
                  setMsg(r.success ? 'تم تعطيل المصادقة الثنائية (TOTP 2FA) بنجاح. أعد تحميل الصفحة.' : r.error || 'كود المصادقة غير صحيح.');
                  if (r.success) setTotpCode('');
                }} className="px-4 py-1.5 rounded-full bg-red-600 hover:bg-red-700 text-white font-bold">تعطيل 2FA</button>
              </div>
            </div>
          ) : !totpSecret ? (
            <button type="button" onClick={async () => {
              if (!user) return;
              const res = await neonDb.setupTotp(user.id);
              if (res.secret) setTotpSecret(res.secret); else setMsg(res.error || '');
            }} className="px-4 py-2 rounded-full bg-[#fe9931] text-white font-bold">توليد مفتاح 2FA</button>
          ) : (
            <div className="space-y-2">
              <p>المفتاح السري: <code className="bg-gray-100 px-2 py-1 rounded font-mono">{totpSecret}</code></p>
              <div className="flex gap-2">
                <input type="text" value={totpCode} onChange={e => setTotpCode(e.target.value)} placeholder="كود التطبيق 6 أرقام" className="px-3 py-1.5 border rounded-xl" />
                <button type="button" onClick={async () => {
                  if (!user) return;
                  const r = await neonDb.confirmTotp(user.id, totpCode);
                  setMsg(r.success ? 'تم تفعيل 2FA بنجاح!' : r.error || 'خطأ');
                }} className="px-4 py-1.5 rounded-full bg-green-600 text-white font-bold">تأكيد</button>
              </div>
            </div>
          )}
          {msg && <p className="font-bold text-[#fe9931]">{msg}</p>}
        </div>

        {/* System Health, Errors, Background Queue, Web Vitals RUM & 48h Breach Reports */}
        <div className="bg-white border rounded-2xl p-5 space-y-5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
            <div>
              <h2 className="font-extrabold text-sm text-[#252a31]">سجل الأخطاء والمراقبة، المهام الخلفية، وبلاغات الحوادث (48 ساعة)</h2>
              <p className="text-[11px] text-gray-500 mt-0.5">
                مراقبة حية للأعطال والمدفوعات المعلقة وجودة Web Vitals مع التنظيف التلقائي للبيانات القديمة.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={async () => {
                  const r = await neonDb.retryBackgroundJobs();
                  setOpsMsg(`تمت معالجة ${r?.processed || 0} مهمة (نجاح: ${r?.succeeded || 0} · تعذر: ${r?.failed || 0})`);
                  const nextJobs = await neonDb.getBackgroundJobsSummary(30).catch(() => null);
                  if (nextJobs) setJobsSummary(nextJobs);
                }}
                className="px-3.5 py-1.5 rounded-full bg-[#252a31] text-white font-bold"
              >
                تشغيل طابور المهام المعلقة ({jobsSummary.counts.pending + jobsSummary.counts.failed})
              </button>
              <button
                type="button"
                onClick={async () => {
                  const r = await neonDb.runRetentionCleanup();
                  setOpsMsg(r?.success ? 'تم تنظيف الجلسات والبيانات منتهية الصلاحية بنجاح.' : r?.error || 'تعذر التنظيف.');
                }}
                className="px-3.5 py-1.5 rounded-full border border-gray-300 bg-white font-bold text-[#252a31]"
              >
                تنظيف البيانات المنتهية (Retention)
              </button>
            </div>
          </div>

          {opsMsg && <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 font-bold">{opsMsg}</div>}

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 rounded-xl bg-red-50 border border-red-200">
              <p className="text-[11px] font-bold text-red-800">أخطاء مفتوحة</p>
              <p className="text-lg font-black text-red-700">{sysErrors.stats.open_total}</p>
            </div>
            <div className="p-3 rounded-xl bg-amber-50 border border-amber-200">
              <p className="text-[11px] font-bold text-amber-900">مهام قيد الانتظار/فاشلة</p>
              <p className="text-lg font-black text-[#b45309]">{jobsSummary.counts.pending + jobsSummary.counts.failed}</p>
            </div>
            <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200">
              <p className="text-[11px] font-bold text-emerald-800">مهام مكتملة</p>
              <p className="text-lg font-black text-emerald-700">{jobsSummary.counts.completed}</p>
            </div>
            <div className="p-3 rounded-xl bg-purple-50 border border-purple-200">
              <p className="text-[11px] font-bold text-purple-900">بلاغات حوادث مفتوحة</p>
              <p className="text-lg font-black text-purple-800">{breachReports.filter(b => b.status === 'open').length}</p>
            </div>
          </div>

          {rumRows.length > 0 && (
            <div className="space-y-2">
              <p className="font-extrabold text-[#252a31]">مؤشرات الأداء الحقيقية للزوار (RUM Web Vitals p75 - آخر 7 أيام):</p>
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                {rumRows.map((m: any) => (
                  <div key={m.metric_name} className="p-2.5 rounded-xl bg-gray-50 border text-center">
                    <p className="font-mono font-extrabold text-[#252a31]">{m.metric_name}</p>
                    <p className="text-sm font-black text-[#b45309]">{m.p75}{m.metric_name === 'CLS' ? '' : ' ms'}</p>
                    <p className="text-[10px] text-gray-500">{m.samples} عينة</p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {breachReports.length > 0 && (
            <div className="space-y-2">
              <p className="font-extrabold text-[#252a31]">سجل بلاغات الحوادث الأمنية والخصوصية (مهلة 48 ساعة):</p>
              <div className="overflow-x-auto border rounded-xl">
                <table className="w-full text-xs text-right">
                  <thead className="bg-gray-50 font-bold text-gray-600">
                    <tr><th className="p-2.5">البلاغ</th><th className="p-2.5">المُبلّغ</th><th className="p-2.5">الملخص</th><th className="p-2.5">الموعد النهائي</th><th className="p-2.5">الحالة</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {breachReports.map(b => (
                      <tr key={b.id}>
                        <td className="p-2.5 font-mono font-bold" dir="ltr">{b.id}</td>
                        <td className="p-2.5">{b.reporter_email || b.reporter_name || '-'}</td>
                        <td className="p-2.5 max-w-xs truncate">{b.summary}</td>
                        <td className="p-2.5 text-[11px]">{new Date(b.deadline_at).toLocaleString('ar-EG')}</td>
                        <td className="p-2.5">
                          <select
                            value={b.status}
                            onChange={async e => {
                              await neonDb.updateBreachReportStatus(b.id, e.target.value);
                              const fresh = await neonDb.listBreachReports(50).catch(() => []);
                              if (Array.isArray(fresh)) setBreachReports(fresh);
                            }}
                            className="px-2 py-1 border rounded-lg bg-white font-bold"
                          >
                            <option value="open">مفتوح</option>
                            <option value="investigating">قيد التحقيق</option>
                            <option value="notified_users">تم إخطار المتأثرين</option>
                            <option value="resolved">مُعالج ومُغلق</option>
                          </select>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {sysErrors.items.length > 0 && (
            <div className="space-y-2">
              <p className="font-extrabold text-[#252a31]">سجل الأعطال التقنية وبوابات الدفع:</p>
              <div className="overflow-x-auto border rounded-xl">
                <table className="w-full text-xs text-right">
                  <thead className="bg-gray-50 font-bold text-gray-600">
                    <tr><th className="p-2.5">الخطورة</th><th className="p-2.5">المصدر</th><th className="p-2.5">الرسالة</th><th className="p-2.5">التوقيت</th><th className="p-2.5">الإجراء</th></tr>
                  </thead>
                  <tbody className="divide-y">
                    {sysErrors.items.slice(0, 20).map(err => (
                      <tr key={err.id}>
                        <td className="p-2.5 font-bold uppercase">{err.severity}</td>
                        <td className="p-2.5 font-mono text-[11px]" dir="ltr">{err.source}</td>
                        <td className="p-2.5 max-w-sm truncate">{err.message}</td>
                        <td className="p-2.5 text-[11px]">{new Date(err.created_at).toLocaleString('ar-EG')}</td>
                        <td className="p-2.5">
                          {err.resolved ? (
                            <span className="text-emerald-700 font-bold">مُعالج ✓</span>
                          ) : (
                            <button
                              type="button"
                              onClick={async () => {
                                await neonDb.resolveSystemError(err.id);
                                const next = await neonDb.getSystemErrors({ limit: 50 }).catch(() => null);
                                if (next?.items) setSysErrors(next);
                              }}
                              className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-bold"
                            >
                              تحديد كمُعالج
                            </button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        <div className="bg-white border rounded-2xl overflow-hidden">
          <table className="w-full text-xs text-right">
            <thead className="bg-gray-50 font-bold text-gray-500"><tr><th className="p-3">الإجراء</th><th className="p-3">المسؤول</th><th className="p-3">الكيان</th><th className="p-3">التاريخ</th></tr></thead>
            <tbody className="divide-y">
              {logs.map(l => (
                <tr key={l.id}><td className="p-3 font-bold">{l.action}</td><td className="p-3">{l.actor_name || l.actor_id || 'System'}</td><td className="p-3">{l.entity} ({l.entity_id})</td><td className="p-3">{new Date(l.created_at).toLocaleString('ar-EG')}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'whatsapp') {
    const saveWaConfig = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusyWa(true);
      setWaStatusBanner(null);
      try {
        const res = await neonDb.saveWhatsAppAdminConfig({
          whatsapp_automation_url: waUrl,
          whatsapp_automation_email: waEmail,
          whatsapp_automation_pass: waPass || undefined,
          whatsapp_auto_triggers: triggers,
          auto_send_on_order: triggers.order_confirmed,
          auto_send_on_status_change: Boolean(
            triggers.payment_verified ||
            triggers.processing ||
            triggers.shipped ||
            triggers.out_for_delivery ||
            triggers.delivered ||
            triggers.cancelled
          ),
          auto_alert_admin_on_order: triggers.admin_new_order,
          admin_alert_whatsapp_number: adminAlertNumber,
          whatsapp_templates: templates
        });
        if (res?.success) {
          setWaStatusBanner({ ok: true, text: 'تم حفظ إعدادات WhatsApp Pro CRM والقوالب في قاعدة البيانات بنجاح.' });
          setWaPass('');
          await loadWhatsAppData();
        } else {
          setWaStatusBanner({ ok: false, text: res?.error || 'تعذر حفظ الإعدادات.' });
        }
      } finally {
        setBusyWa(false);
      }
    };

    const runTestConnection = async () => {
      setBusyWa(true);
      setWaStatusBanner(null);
      try {
        const res = await neonDb.testWhatsAppConnection();
        setWaStatusBanner({
          ok: Boolean(res?.success),
          text: res?.success ? (res.message || 'تم الاتصال بمنصة WhatsApp Pro CRM بنجاح!') : (res?.error || 'تعذر الاتصال.')
        });
      } finally {
        setBusyWa(false);
      }
    };

    const runTestSend = async (e: React.FormEvent) => {
      e.preventDefault();
      setBusyWa(true);
      setWaStatusBanner(null);
      try {
        const res = await neonDb.sendTestWhatsApp(testPhone, testText);
        setWaStatusBanner({
          ok: Boolean(res?.success),
          text: res?.success
            ? `تم إرسال الرسالة التجريبية إلى ${testPhone} بنجاح!`
            : `تعذر الإرسال عبر CRM (${res?.error || 'خطأ غير معروف'})`
        });
        await loadWhatsAppData();
      } finally {
        setBusyWa(false);
      }
    };

    return (
      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2">
              <MessageCircle className="w-5 h-5 text-[#fe9931]" />
              <span>أتمتة WhatsApp Pro CRM وقوالب الرسائل</span>
            </h1>
            <p className="text-xs text-gray-500 mt-1">
              إرسال تلقائي لرسائل تأكيد الطلب وتحديثات الشحن والدفع، مع إمكانية تبديل حساب CRM لرقم قمر الخاص في أي وقت.
            </p>
          </div>
          <button
            type="button"
            disabled={busyWa}
            onClick={runTestConnection}
            className="px-4 py-2 rounded-full bg-[#25D366] hover:bg-[#1ebd5a] text-white text-xs font-bold flex items-center gap-1.5 disabled:opacity-50"
          >
            <PlugZap className="w-4 h-4" />
            <span>اختبار الاتصال بـ CRM</span>
          </button>
        </div>

        {waStatusBanner && (
          <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-center gap-2 border ${waStatusBanner.ok ? 'bg-green-50 text-green-800 border-green-200' : 'bg-red-50 text-red-700 border-red-200'}`}>
            {waStatusBanner.ok ? <CheckCircle2 className="w-4 h-4 shrink-0" /> : <AlertCircle className="w-4 h-4 shrink-0" />}
            <span>{waStatusBanner.text}</span>
          </div>
        )}

        <form onSubmit={saveWaConfig} className="space-y-6">
          {/* CRM Account Config */}
          <div className="bg-white border rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <p className="font-extrabold text-sm text-[#252a31]">بيانات حساب WhatsApp Pro CRM</p>
              <span className="px-2.5 py-1 rounded-full bg-amber-50 text-[#fe9931] font-bold">
                {envConfigured ? 'متصل بإعدادات السيرفر الاحتياطية (201554826209)' : 'يقرأ من بيانات الحفظ أدناه'}
              </span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1 font-bold">
                <span>رابط الخادم (WhatsApp CRM URL)</span>
                <input
                  type="url"
                  dir="ltr"
                  value={waUrl}
                  onChange={e => setWaUrl(e.target.value)}
                  placeholder="https://whatsapp-pro-crm-production-613b.up.railway.app"
                  className="w-full px-3 py-2 border rounded-xl font-normal"
                />
              </label>
              <label className="space-y-1 font-bold">
                <span>بريد الحساب (CRM Email)</span>
                <input
                  type="text"
                  dir="ltr"
                  value={waEmail}
                  onChange={e => setWaEmail(e.target.value)}
                  placeholder="201554826209@whatsapp.pro"
                  className="w-full px-3 py-2 border rounded-xl font-normal"
                />
              </label>
              <label className="space-y-1 font-bold">
                <span>كلمة المرور {hasSavedPass ? '(محفوظة — اتركها فارغة للإبقاء عليها)' : '(CRM Password)'}</span>
                <input
                  type="password"
                  dir="ltr"
                  value={waPass}
                  onChange={e => setWaPass(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 border rounded-xl font-normal"
                />
              </label>
            </div>

            <label className="space-y-1 font-bold bg-amber-50/50 border border-amber-200 p-3 rounded-xl block">
              <span>رقم واتساب الأدمن لاستلام تنبيهات الطلبات (يدعم أكثر من رقم مفصولين بفاصلة ,)</span>
              <input
                type="text"
                dir="ltr"
                value={adminAlertNumber}
                onChange={e => setAdminAlertNumber(e.target.value)}
                placeholder="01003732029, 01554826209"
                className="w-full px-3 py-1.5 border rounded-lg bg-white font-normal"
              />
            </label>

            <div className="rounded-2xl border border-gray-200 bg-gray-50/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-extrabold text-sm text-[#252a31]">
                    التحكم الفردي في الإرسال التلقائي عبر واتساب (هل يتعمل ولا ميتعملش؟)
                  </p>
                  <p className="text-[11px] text-gray-500 mt-0.5">
                    أي مربع غير محدد لن تُرسل رسالته تلقائياً، ويمكنك إرسالها يدوياً من جدول الطلبات متى أردت.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setAllTriggers(true)}
                    className="px-3 py-1.5 rounded-full bg-green-50 hover:bg-green-100 text-green-800 border border-green-200 font-bold text-[11px]"
                  >
                    تفعيل الكل تلقائياً
                  </button>
                  <button
                    type="button"
                    onClick={() => setAllTriggers(false)}
                    className="px-3 py-1.5 rounded-full bg-white hover:bg-gray-100 text-gray-700 border border-gray-300 font-bold text-[11px]"
                  >
                    إيقاف التلقائي للكل (يدوي فقط)
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {AUTO_TRIGGER_OPTIONS.map(opt => {
                  const checked = Boolean(triggers[opt.key]);
                  return (
                    <label
                      key={opt.key}
                      className={`flex items-start gap-2.5 p-3 rounded-xl border cursor-pointer transition ${
                        checked
                          ? 'bg-green-50/70 border-green-300'
                          : 'bg-white border-gray-200 hover:border-gray-300'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={e =>
                          setTriggers(prev => ({
                            ...prev,
                            [opt.key]: e.target.checked
                          }))
                        }
                        className="mt-0.5 w-4 h-4 accent-[#fe9931]"
                      />
                      <div className="min-w-0">
                        <span className="font-extrabold text-[#252a31] block leading-snug">{opt.title}</span>
                        <span className="text-[11px] text-gray-500 block mt-0.5 font-normal">{opt.desc}</span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 7 Editable Templates */}
          <div className="bg-white border rounded-2xl p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
              <div>
                <p className="font-extrabold text-sm text-[#252a31]">قوالب الرسائل الجاهزة لقمر للعطور</p>
                <p className="text-[11px] text-gray-500 mt-0.5">
                  المتغيرات المتاحة: <code dir="ltr" className="bg-gray-100 px-1.5 py-0.5 rounded">{'{customer_name} {customer_phone} {customer_whatsapp} {customer_wa_link} {order_number} {items} {total} {shipping_fee} {payment_method} {payment_reference} {gateway_provider} {gateway_mode} {acquirer_info} {kashier_order_ref} {card_info} {card_holder} {card_expiry} {response_code} {failure_reason} {gateway_message_en} {diagnostic_hint} {client_ip} {retry_payment_url} {governorate} {address} {maps_url} {courier_name} {cod_due}'}</code>
                </p>
              </div>
              <button
                type="submit"
                disabled={busyWa}
                className="px-6 py-2 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-white font-bold disabled:opacity-50"
              >
                حفظ الإعدادات والقوالب
              </button>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {TEMPLATE_LABELS.map(item => (
                <div key={item.key} className="p-3.5 rounded-xl bg-gray-50 border space-y-2">
                  <div>
                    <p className="font-extrabold text-[#252a31]">{item.title}</p>
                    <p className="text-[11px] text-gray-500">{item.desc}</p>
                  </div>
                  <textarea
                    rows={5}
                    value={templates[item.key] || ''}
                    onChange={e => setTemplates(prev => ({ ...prev, [item.key]: e.target.value }))}
                    className="w-full p-2.5 border rounded-xl bg-white text-xs leading-relaxed"
                  />
                </div>
              ))}
            </div>
          </div>
        </form>

        {/* Instant Test Send */}
        <form onSubmit={runTestSend} className="bg-white border rounded-2xl p-5 space-y-3 text-xs">
          <p className="font-extrabold text-sm text-[#252a31] flex items-center gap-2">
            <Send className="w-4 h-4 text-[#fe9931]" />
            <span>إرسال رسالة تجريبية الآن</span>
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <input type="tel" dir="ltr" value={testPhone} onChange={e => setTestPhone(e.target.value)} placeholder="01xxxxxxxxx" className="px-3 py-2 border rounded-xl" required />
            <input type="text" value={testText} onChange={e => setTestText(e.target.value)} placeholder="نص الرسالة" className="sm:col-span-2 px-3 py-2 border rounded-xl" required />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="submit" disabled={busyWa} className="px-5 py-2 rounded-full bg-[#25D366] text-white font-bold flex items-center gap-1.5">
              <Send className="w-3.5 h-3.5" />
              <span>إرسال عبر WhatsApp CRM</span>
            </button>
            <a href={whatsappUrl(testPhone, testText)} target="_blank" rel="noreferrer" className="px-5 py-2 rounded-full border border-gray-300 font-bold text-[#252a31] flex items-center gap-1.5">
              <ExternalLink className="w-3.5 h-3.5" />
              <span>فتح في واتساب ويب يدوياً</span>
            </a>
          </div>
        </form>

        {/* Notification Logs */}
        <div className="bg-white border rounded-2xl overflow-hidden">
          <div className="px-5 py-3.5 border-b flex items-center justify-between">
            <p className="font-extrabold text-sm text-[#252a31]">سجل رسائل الواتساب المرسلة ({waLogs.length})</p>
            <button type="button" onClick={loadWhatsAppData} className="text-xs font-bold text-[#fe9931] flex items-center gap-1">
              <RefreshCw className="w-3.5 h-3.5" /> تحديث
            </button>
          </div>
          <table className="w-full text-xs text-right">
            <thead className="bg-gray-50 font-bold text-gray-500">
              <tr><th className="p-3">رقم الطلب</th><th className="p-3">العميل</th><th className="p-3">النوع</th><th className="p-3">الحالة</th><th className="p-3">التوقيت</th><th className="p-3">إجراء</th></tr>
            </thead>
            <tbody className="divide-y">
              {waLogs.length === 0 ? (
                <tr><td colSpan={6} className="p-6 text-center text-gray-400">لم تُرسل رسائل أوتوماتيكية بعد.</td></tr>
              ) : waLogs.map(log => (
                <tr key={log.id}>
                  <td className="p-3 font-bold" dir="ltr">{log.order_number || log.order_id || 'اختبار'}</td>
                  <td className="p-3" dir="ltr">{log.phone}</td>
                  <td className="p-3 font-bold">{log.notification_type}</td>
                  <td className="p-3">
                    <span className={`px-2 py-0.5 rounded-full font-bold ${log.status === 'sent' ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {log.status === 'sent' ? 'تم الإرسال ✓' : 'تعذر'}
                    </span>
                    {log.error_message && <p className="text-[10px] text-red-600 mt-0.5 max-w-xs truncate">{log.error_message}</p>}
                  </td>
                  <td className="p-3 text-gray-500">{new Date(log.created_at).toLocaleString('ar-EG')}</td>
                  <td className="p-3">
                    <a href={whatsappUrl(log.phone, log.message_text)} target="_blank" rel="noreferrer" className="text-[#25D366] font-bold hover:underline">
                      فتح يدوي
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  }

  if (section === 'emails') {
    return <AdminEmailSettingsCard storeEmail={settings?.email} />;
  }

  // settings
  return (
    <div className="space-y-5">
      <h1 className="text-xl font-extrabold text-[#252a31] flex items-center gap-2"><Settings className="w-5 h-5 text-[#fe9931]" /><span>إعدادات المتجر والهيرو بانر</span></h1>
      {msg && <div className="p-3 rounded-xl bg-green-50 text-green-700 text-xs font-bold">{msg}</div>}
      {errMsg && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{errMsg}</div>}
      <form
        onSubmit={async e => {
          e.preventDefault();
          setMsg('');
          setErrMsg('');
          try {
            const { bundle_offers: _ignoredOffers, ...restSettings } = formSettings;
            await updateSettings(restSettings);
            setMsg('تم حفظ الإعدادات وتحديثها في قاعدة البيانات.');
          } catch (err: any) {
            setErrMsg(err?.message || 'تعذر حفظ الإعدادات. راجع صلاحيات الحساب.');
          }
        }}
        className="bg-white border rounded-2xl p-6 space-y-4 text-xs"
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <label className="space-y-1 font-bold"><span>عنوان البانر الرئيسي (Hero)</span><input type="text" value={formSettings.hero_heading} onChange={e => setFormSettings({ ...formSettings, hero_heading: e.target.value })} className="w-full px-3 py-2 border rounded-xl" /></label>
          <label className="space-y-1 font-bold"><span>رقم الواتساب</span><input type="text" value={formSettings.whatsapp_number} onChange={e => setFormSettings({ ...formSettings, whatsapp_number: e.target.value })} className="w-full px-3 py-2 border rounded-xl" /></label>
          <label className="space-y-1 font-bold"><span>عنوان المحل المعروض</span><input type="text" value={formSettings.address_ar || ''} onChange={e => setFormSettings({ ...formSettings, address_ar: e.target.value })} className="w-full px-3 py-2 border rounded-xl" /></label>
          <label className="space-y-1 font-bold"><span>رابط موقع المحل على خرائط جوجل (Google Maps)</span><input type="url" dir="ltr" value={formSettings.store_maps_url || ''} onChange={e => setFormSettings({ ...formSettings, store_maps_url: e.target.value })} placeholder="https://maps.app.goo.gl/..." className="w-full px-3 py-2 border rounded-xl font-mono" /></label>
          <label className="space-y-1 font-bold sm:col-span-2"><span>رسوم الشحن الافتراضية (الاحتياطية)</span><input type="number" min={0} value={formSettings.shipping_fee} onChange={e => setFormSettings({ ...formSettings, shipping_fee: Number(e.target.value) })} className="w-full px-3 py-2 border rounded-xl" /></label>
        </div>

        {/* Legal, Commercial Register, Tax ID & VAT Settings */}
        <div className="bg-gray-50 border rounded-2xl p-4 space-y-3">
          <p className="font-extrabold text-[#252a31]">بيانات السجل التجاري والبطاقة الضريبية والفاتورة الإلكترونية</p>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <label className="space-y-1 font-bold">
              <span>الاسم التجاري / الكيان القانوني</span>
              <input type="text" value={formSettings.legal_entity_name || ''} onChange={e => setFormSettings({ ...formSettings, legal_entity_name: e.target.value })} placeholder="مثال: قمر للعطور ذ.م.م" className="w-full px-3 py-2 border rounded-xl bg-white" />
            </label>
            <label className="space-y-1 font-bold">
              <span>رقم السجل التجاري (اختياري)</span>
              <input type="text" dir="ltr" value={formSettings.commercial_register || ''} onChange={e => setFormSettings({ ...formSettings, commercial_register: e.target.value })} placeholder="مثال: 123456" className="w-full px-3 py-2 border rounded-xl bg-white font-mono" />
            </label>
            <label className="space-y-1 font-bold">
              <span>رقم التسجيل الضريبي (اختياري)</span>
              <input type="text" dir="ltr" value={formSettings.tax_id || ''} onChange={e => setFormSettings({ ...formSettings, tax_id: e.target.value })} placeholder="xxx-xxx-xxx" className="w-full px-3 py-2 border rounded-xl bg-white font-mono" />
            </label>
            <label className="space-y-1 font-bold">
              <span>نسبة الضريبة % (VAT - الافتراضي 0%)</span>
              <input type="number" min={0} max={30} step={0.5} value={Number(formSettings.vat_rate || 0)} onChange={e => setFormSettings({ ...formSettings, vat_rate: Math.max(0, Math.min(30, Number(e.target.value) || 0)) })} className="w-full px-3 py-2 border rounded-xl bg-white" />
            </label>
          </div>
        </div>
        <label className="flex items-center gap-2 font-bold">
          <input type="checkbox" checked={formSettings.announcement_enabled} onChange={e => setFormSettings({ ...formSettings, announcement_enabled: e.target.checked })} className="accent-[#fe9931]" />
          تفعيل شريط الإعلانات العلوي ({formSettings.announcement_text})
        </label>
        <PaymentGatewaySettingsCard />
        <MarketingAdToolsCard formSettings={formSettings} setFormSettings={setFormSettings} />
        <button type="submit" className="px-6 py-2.5 rounded-full bg-[#fe9931] text-white font-bold">حفظ الإعدادات</button>
      </form>
      <GovernorateShippingRatesCard
        settings={settings}
        onFormShippingChange={(patch: ShippingConfigPatch) =>
          setFormSettings(prev => ({ ...prev, ...patch }))
        }
        onSaveShippingConfig={async (patch: ShippingConfigPatch) => {
          setFormSettings(prev => ({ ...prev, ...patch }));
          await updateSettings(patch);
        }}
      />
      <PolicyPagesEditorCard
        settings={settings}
        onSavePolicyPages={async (nextPolicyPages: PolicyPagesConfig) => {
          setFormSettings(prev => ({ ...prev, policy_pages: nextPolicyPages }));
          const { bundle_offers: _ignoredOffers, ...restSettings } = formSettings;
          await updateSettings({ ...restSettings, policy_pages: nextPolicyPages });
        }}
      />
    </div>
  );
};
