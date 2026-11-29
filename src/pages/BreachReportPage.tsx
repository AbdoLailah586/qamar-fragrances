import React, { useState } from 'react';
import { ShieldAlert, CheckCircle2 } from 'lucide-react';
import { neonDb } from '../services/neonDb';
import { useAuth } from '../context/AuthContext';

export const BreachReportPage: React.FC = () => {
  const { user } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [email, setEmail] = useState(user?.email || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [severity, setSeverity] = useState('high');
  const [summary, setSummary] = useState('');
  const [loading, setLoading] = useState(false);
  const [submittedId, setSubmittedId] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await neonDb.submitBreachReport({
        reporterName: name,
        reporterEmail: email,
        reporterPhone: phone,
        summary,
        severity
      });
      if (res?.success && res.report?.id) {
        setSubmittedId(res.report.id);
      } else {
        setError(res?.error || 'تعذر تسجيل البلاغ الأمني.');
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر إرسال البلاغ.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-xl mx-auto px-4 py-12" dir="rtl">
      <div className="bg-white border border-gray-200 rounded-3xl shadow-sm p-6 sm:p-8 space-y-5">
        <div className="flex items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-red-50 border border-red-200 text-red-700 flex items-center justify-center shrink-0">
            <ShieldAlert className="w-6 h-6" />
          </div>
          <div>
            <h1 className="text-xl font-extrabold text-[#252a31]">الإبلاغ عن حادث أمني أو انتهاك بيانات</h1>
            <p className="text-xs text-gray-600 mt-0.5">
              نلتزم بالتحقيق والتواصل أو الإخطار النظامي خلال مدة لا تتجاوز 48 ساعة من استلام أي بلاغ.
            </p>
          </div>
        </div>

        {submittedId ? (
          <div className="p-5 rounded-2xl bg-green-50 border border-green-200 text-green-900 space-y-2 text-xs">
            <div className="flex items-center gap-2 font-extrabold text-sm">
              <CheckCircle2 className="w-5 h-5 text-green-700" />
              <span>تم تسجيل البلاغ الأمني وإشعار فريق الأمان فوراً</span>
            </div>
            <p>رقم البلاغ المرجعي: <strong dir="ltr">{submittedId}</strong></p>
            <p>بدأ عداد الاستجابة القانونية (48 ساعة)، وسيتم التعامل مع البلاغ بأعلى أولوية.</p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{error}</div>}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="br-name" className="block text-xs font-bold text-gray-700 mb-1">الاسم</label>
                <input id="br-name" type="text" value={name} onChange={e => setName(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
              </div>
              <div>
                <label htmlFor="br-phone" className="block text-xs font-bold text-gray-700 mb-1">رقم الموبايل</label>
                <input id="br-phone" type="tel" dir="ltr" value={phone} onChange={e => setPhone(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
              </div>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="br-email" className="block text-xs font-bold text-gray-700 mb-1">البريد الإلكتروني للتواصل</label>
                <input id="br-email" type="email" dir="ltr" required value={email} onChange={e => setEmail(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]" />
              </div>
              <div>
                <label htmlFor="br-severity" className="block text-xs font-bold text-gray-700 mb-1">مستوى الخطورة</label>
                <select id="br-severity" value={severity} onChange={e => setSeverity(e.target.value)} className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 bg-white text-sm">
                  <option value="critical">حرج (وصول غير مصرح به / تسريب)</option>
                  <option value="high">مرتفع (اشتباه اختراق حساب)</option>
                  <option value="medium">متوسط (ثغرة أمنية تقنية)</option>
                  <option value="low">منخفض (ملاحظة خصوصية)</option>
                </select>
              </div>
            </div>
            <div>
              <label htmlFor="br-summary" className="block text-xs font-bold text-gray-700 mb-1">تفاصيل الواقعة أو الشكوى الأمنية</label>
              <textarea
                id="br-summary"
                rows={4}
                required
                minLength={10}
                value={summary}
                onChange={e => setSummary(e.target.value)}
                placeholder="صف ما حدث، التاريخ التقريبي، أو الرابط/الطلب المتأثر لنتمكن من التحقيق الفوري..."
                className="w-full px-3.5 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-red-600 hover:bg-red-700 text-white font-extrabold text-sm disabled:opacity-60 transition"
            >
              {loading ? 'جاري الإرسال...' : 'إرسال البلاغ الأمني فوراً'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
