import React, { useState } from 'react';
import { MailX, CheckCircle2 } from 'lucide-react';
import { neonDb } from '../services/neonDb';
import { useStore } from '../context/StoreContext';

export const UnsubscribePage: React.FC = () => {
  const { navigate } = useStore();
  const initialEmail =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('email') || '' : '';
  const [email, setEmail] = useState(initialEmail);
  const [reason, setReason] = useState('');
  const [loading, setLoading] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await neonDb.unsubscribeMarketing(email, reason);
      if (res?.success) {
        setDone(true);
      } else {
        setError(res?.error || 'تعذر تنفيذ الطلب.');
      }
    } catch (err: any) {
      setError(err?.message || 'تعذر تنفيذ الطلب.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12" dir="rtl">
      <div className="bg-white border border-gray-200 rounded-3xl shadow-sm p-6 sm:p-8 space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-gray-100 text-[#252a31] flex items-center justify-center mx-auto">
          <MailX className="w-6 h-6" />
        </div>
        <div className="text-center space-y-1">
          <h1 className="text-xl font-extrabold text-[#252a31]">إلغاء الاشتراك في العروض التسويقية</h1>
          <p className="text-xs text-gray-600 leading-relaxed">
            سيتم إيقاف الرسائل التسويقية والعروض الترويجية فوراً مع بقاء إشعارات الطلبات والفواتير الأساسية فقط عند الطلب.
          </p>
        </div>

        {done ? (
          <div className="space-y-4 text-center">
            <div className="p-4 rounded-2xl bg-green-50 border border-green-200 text-green-800 text-xs font-bold flex items-center justify-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>تم إلغاء الاشتراك التسويقي لبريدك الإلكتروني بنجاح.</span>
            </div>
            <button
              type="button"
              onClick={() => navigate('home')}
              className="px-6 py-2.5 rounded-full bg-[#252a31] text-white text-xs font-bold"
            >
              العودة للمتجر
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            {error && <div className="p-3 rounded-xl bg-red-50 text-red-700 text-xs font-bold">{error}</div>}
            <div>
              <label htmlFor="unsub-email" className="block text-xs font-bold text-gray-700 mb-1.5">
                البريد الإلكتروني
              </label>
              <input
                id="unsub-email"
                type="email"
                required
                dir="ltr"
                value={email}
                onChange={e => setEmail(e.target.value)}
                placeholder="name@example.com"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
              />
            </div>
            <div>
              <label htmlFor="unsub-reason" className="block text-xs font-bold text-gray-700 mb-1.5">
                سبب الإلغاء (اختياري)
              </label>
              <textarea
                id="unsub-reason"
                rows={2}
                value={reason}
                onChange={e => setReason(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-sm disabled:opacity-60 transition"
            >
              {loading ? 'جاري التنفيذ...' : 'تأكيد إلغاء الاشتراك'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
