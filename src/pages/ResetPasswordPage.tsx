import React, { useState } from 'react';
import { Lock, CheckCircle2, ArrowRight } from 'lucide-react';
import { neonDb } from '../services/neonDb';
import { useStore } from '../context/StoreContext';
import { useAuth } from '../context/AuthContext';

export const ResetPasswordPage: React.FC = () => {
  const { navigate } = useStore();
  const { openAuthModal } = useAuth();
  const initialToken =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('token') || '' : '';

  const [token] = useState(initialToken);
  const [newPass, setNewPass] = useState('');
  const [confirmPass, setConfirmPass] = useState('');
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState<{ ok: boolean; msg: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus(null);
    if (!token) {
      setStatus({ ok: false, msg: 'رابط إعادة التعيين غير مكتمل أو مفقود.' });
      return;
    }
    if (newPass.length < 8 || !/[\p{L}]/u.test(newPass) || !/[0-9\u0660-\u0669]/.test(newPass)) {
      setStatus({ ok: false, msg: 'يجب أن تكون كلمة المرور 8 أحرف على الأقل وتحتوي على حروف وأرقام.' });
      return;
    }
    if (newPass !== confirmPass) {
      setStatus({ ok: false, msg: 'كلمتا المرور غير متطابقتين.' });
      return;
    }
    setLoading(true);
    try {
      const res = await neonDb.resetPassword(token, newPass);
      if (res?.success) {
        setStatus({ ok: true, msg: res.message || 'تم تحديث كلمة المرور بنجاح.' });
      } else {
        setStatus({ ok: false, msg: res?.error || 'تعذر إعادة تعيين كلمة المرور.' });
      }
    } catch (err: any) {
      setStatus({ ok: false, msg: err?.message || 'تعذر الاتصال بالخادم.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-md mx-auto px-4 py-12" dir="rtl">
      <div className="bg-white border border-gray-200 rounded-3xl shadow-sm p-6 sm:p-8 space-y-5">
        <div className="w-12 h-12 rounded-2xl bg-amber-50 border border-amber-200 text-[#b45309] flex items-center justify-center mx-auto">
          <Lock className="w-6 h-6" />
        </div>
        <div className="text-center space-y-1">
          <h1 className="text-xl font-extrabold text-[#252a31]">تعيين كلمة مرور جديدة</h1>
          <p className="text-xs text-gray-600 leading-relaxed">
            سيتم إغلاق كل الجلسات المسجلة تلقائياً على جميع الأجهزة بعد حفظ كلمة المرور الجديدة.
          </p>
        </div>

        {status && (
          <div className={`p-3.5 rounded-2xl text-xs font-bold flex items-start gap-2 ${status.ok ? 'bg-green-50 text-green-800 border border-green-200' : 'bg-red-50 text-red-700 border border-red-200'}`}>
            {status.ok && <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />}
            <span>{status.msg}</span>
          </div>
        )}

        {status?.ok ? (
          <button
            type="button"
            onClick={() => {
              navigate('home');
              openAuthModal('سجّل الدخول بكلمة مرورك الجديدة الآن');
            }}
            className="w-full py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-sm flex items-center justify-center gap-2 transition"
          >
            <span>تسجيل الدخول الآن</span>
            <ArrowRight className="w-4 h-4 rotate-180" />
          </button>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="reset-new-password" className="block text-xs font-bold text-gray-700 mb-1.5">
                كلمة المرور الجديدة
              </label>
              <input
                id="reset-new-password"
                type="password"
                required
                dir="ltr"
                value={newPass}
                onChange={e => setNewPass(e.target.value)}
                placeholder="مثال: Qamar2026"
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
              />
              <p className="text-[11px] text-gray-500 mt-1">8 أحرف على الأقل وتتضمن حروفاً وأرقاماً</p>
            </div>
            <div>
              <label htmlFor="reset-confirm-password" className="block text-xs font-bold text-gray-700 mb-1.5">
                تأكيد كلمة المرور
              </label>
              <input
                id="reset-confirm-password"
                type="password"
                required
                dir="ltr"
                value={confirmPass}
                onChange={e => setConfirmPass(e.target.value)}
                className="w-full px-4 py-2.5 rounded-xl border border-gray-200 text-sm focus:outline-none focus:border-[#fe9931]"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full py-3 rounded-full bg-[#fe9931] hover:bg-[#e88722] text-[#181b20] font-extrabold text-sm disabled:opacity-60 transition"
            >
              {loading ? 'جاري الحفظ...' : 'حفظ كلمة المرور الجديدة'}
            </button>
          </form>
        )}
      </div>
    </div>
  );
};
